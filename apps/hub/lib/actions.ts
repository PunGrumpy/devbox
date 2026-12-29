import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import type { CopyAsk } from "@/lib/copy-ask";
import { isSettingUp } from "@/lib/drift";
import { allowedOps } from "@/lib/host";
import { t3Answers } from "@/lib/machines";
import type { Cloudflare, Machine, Snapshot } from "@/lib/machines";
import { may } from "@/lib/roles";
import type { Ask } from "@/lib/roles";
import type { SkillRef } from "@/lib/skills";
import { needsUpdate } from "@/lib/version";
import {
  garbled,
  gaveUp,
  late,
  mayHaveRun,
  noAnswer,
  unreadable,
  WAIT_MS,
} from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_ACCEPTED = 202;
const HTTP_NO_CONTENT = 204;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_TOO_LARGE = 413;
const HTTP_SERVER_ERROR = 500;
const HTTP_BAD_GATEWAY = 502;
const HTTP_UNAVAILABLE = 503;
const HTTP_GATEWAY_TIMEOUT = 504;

const MINUTES_VALID = 15;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;

export const PAIR_TTL_MS = MINUTES_VALID * SECONDS_PER_MINUTE * MS_PER_SECOND;

export type MachineAction =
  | "forget"
  | "pair"
  | "publish"
  | "reboot"
  | "remove"
  | "take-down"
  | "unpublish"
  | "update"
  | "updates";

type CloudflareAction = "connect" | "disconnect";

type SetupAction = "apply" | "copy";

type HubAction = CloudflareAction | MachineAction | SetupAction;

export interface Named {
  readonly id: string;
  readonly name: string;
}

interface Choices {
  readonly options: readonly Named[];
  readonly what: "account" | "zone";
}

interface ActionReply {
  readonly accounts?: readonly Named[] | null;
  readonly error?: string | null;
  readonly kind?: Cloudflare["kind"] | null;
  readonly run?: string;
  readonly step?: string | null;
  readonly url?: string | null;
  readonly zone?: string | null;
  readonly zones?: readonly Named[] | null;
}

export interface ActionOutcome {
  readonly choices?: Choices;
  readonly message: string;
  readonly ok: boolean;
  readonly run: string | null;
  readonly signedOut: boolean;
  readonly url: string | null;
}

export type MachineActionState =
  | { readonly action: MachineAction; readonly phase: "confirming" }
  | { readonly action: MachineAction; readonly phase: "sending" }
  | {
      readonly action: MachineAction;
      readonly message: string;
      readonly ok: boolean;
      readonly phase: "done";
      readonly run: string | null;
      readonly url: string | null;
    };

const namedSchema = z.object({ id: z.string(), name: z.string() });

const replyBodySchema = z.object({
  accounts: z.array(namedSchema).optional(),
  error: z.string().optional(),
  kind: z.enum(["token", "oauth"]).optional(),
  run: z.string().optional(),
  step: z.string().optional(),
  url: z.string().optional(),
  zone: z.string().optional(),
  zones: z.array(namedSchema).optional(),
});

const safeLink = (value: string | null | undefined) => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  try {
    const parsed = new URL(value);

    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? value
      : null;
  } catch {
    return null;
  }
};

const SENTENCE_END = /[.!?]$/u;
const SENTENCE_START = /^[A-Z]/u;

const trimStop = (text: string) => {
  const trimmed = text.trim();
  let end = trimmed.length;

  while (end > 0 && trimmed[end - 1] === ".") {
    end -= 1;
  }

  return trimmed.slice(0, end);
};

const stepFailure = (
  verb: string,
  name: string,
  reply: ActionReply,
  fallback: string
) => {
  const error = reply.error?.trim() ?? "";

  if (SENTENCE_START.test(error) && error.includes(" ")) {
    return SENTENCE_END.test(error) ? error : `${error}.`;
  }

  const step = reply.step?.trim() ?? "";
  const at = step === "" ? error : step;

  return at === "" ? fallback : `${verb} ${name} failed at ${trimStop(at)}.`;
};

const ok: (message: string, url?: string | null) => ActionOutcome = (
  message,
  url = null
) => ({
  message,
  url,
  ok: true,
  run: null,
  signedOut: false,
});

const fail: (message: string, signedOut?: boolean) => ActionOutcome = (
  message,
  signedOut = false
) => ({
  message,
  signedOut,
  ok: false,
  run: null,
  url: null,
});

type ReplyHandler = (name: string, reply: ActionReply) => ActionOutcome;

interface ActionSpec {
  readonly busyLabel: string;
  readonly confirm: ((name: string, zone: string | null) => string) | null;
  readonly label: string;
  /** What may have come of a request the hub never answered, or null when it changes nothing. */
  readonly mayHave: ((name: string) => string) | null;
  readonly method: "DELETE" | "POST" | "PUT";
  readonly path: (name: string) => string;
  readonly replies: ReadonlyMap<number, ReplyHandler>;
  readonly sending: (name: string) => string;
  readonly ttlMs: number | null;
}

export const tunnelHostname = (name: string, zone: string) =>
  `t3-${name.toLowerCase().replaceAll(/[^a-z0-9]/gu, "-")}.${zone}`;

export const trustCommand = (key: string) => `devbox up --spoke --trust=${key}`;

/**
 * What a machine runs to stop trusting this hub by itself. A hub on Cloudflare (`hubUrl`) also
 * gave it a join token and an address to report to, which go too.
 */
export const leaveCommand = (key: string, hubUrl: string | null) =>
  hubUrl === null
    ? `devbox leave --trust=${key}`
    : `devbox leave --trust=${key} --hub-url ${hubUrl}`;

/**
 * How a machine can come off this hub: it leaves when its spoke trusts the hub and it is not
 * public, which it must stop being first. A machine whose spoke does not take the hub's requests
 * can only be forgotten, by a hub on Cloudflare (`enroll`) that has its join token. A hub on a
 * machine lists every machine on the tailnet, so it can only say what to run on one with no spoke
 * that answers, and has nothing to do for one that does not trust it.
 */
export const removalOf = (machine: Machine, enroll: boolean) => {
  if (!may(machine.role, ASK_OF.remove)) {
    return null;
  }

  if (machine.spoke === "trusted") {
    return machine.tunnel === null
      ? ("remove" satisfies Removal)
      : ("unpublish" satisfies Removal);
  }

  if (enroll) {
    return "forget" satisfies Removal;
  }

  return machine.spoke === null ? ("command" satisfies Removal) : null;
};

type Removal = "command" | "forget" | "remove" | "unpublish";

/** What the page says before `name` comes off the hub. For `command` and `forget`, what to run on the machine follows it. */
export const removalWords = (removal: Removal, name: string) =>
  ({
    command: `This hub lists every machine on your tailnet. If ${name} trusts this hub, it keeps doing so until you run this on it:`,
    forget: `The hub forgets ${name}, its history and its join token. ${name} is not told, and keeps trusting this hub until you run this on it:`,
    remove: `${name} stops trusting this hub and forgets its join token, and its daemon stops once no hub is left. Its agents, apps, tools, skills and files stay on ${name}. Adding it again takes a new install.`,
    unpublish: `${name} is public. Unpublish it first, then remove it.`,
  })[removal];

export const withoutSpoke = (machines: readonly Machine[]) =>
  machines.flatMap(({ kind, name, spoke, tailscale }) => {
    if (kind === "windows" || spoke !== null) {
      return [];
    }

    return tailscale?.online === true && tailscale.ip !== ""
      ? [{ ip: tailscale.ip, name }]
      : [];
  });

export const connectedSentence = ({ kind, zone }: Cloudflare) =>
  kind === "token"
    ? `Connected to ${zone} with an API token.`
    : `Connected to ${zone} through OAuth.`;

export const canPair = (machine: Machine) =>
  machine.spoke === "trusted" && t3Answers(machine);

const hasTunnelName = ({ name }: Pick<Machine, "name">) =>
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\./u.test(tunnelHostname(name, ""));

/**
 * Whether `machine` can be published now. Its name counts too: `t3-` before one of more than 60
 * letters makes a label longer than the 63 that DNS takes, and the hub refuses that.
 */
export const canPublish = (machine: Machine, cloudflare: Cloudflare | null) =>
  cloudflare !== null &&
  machine.spoke === "trusted" &&
  machine.tunnel === null &&
  hasTunnelName(machine);

export const canUnpublish = (machine: Machine, cloudflare: Cloudflare | null) =>
  cloudflare !== null && machine.spoke === "trusted" && machine.tunnel !== null;

/** What of the hub decides what can be done to a machine: its Cloudflare zone and the newest T3 Code. */
export interface Reach {
  readonly cloudflare: Cloudflare | null;
  readonly latest: string | null;
}

const ASK_OF = {
  forget: "forget",
  pair: "pair",
  publish: "tunnel",
  reboot: "reboot",
  remove: "leave",
  "take-down": "take-down",
  unpublish: "untunnel",
  update: "update",
  updates: "updates",
} as const satisfies Record<MachineAction, Ask>;

/** The `Reach` a snapshot of the hub gives every row of the page. */
export const reachOf = ({
  cloudflare,
  latest,
}: Pick<Snapshot, "cloudflare" | "latest">) =>
  ({ cloudflare, latest: latest.t3 }) satisfies Reach;

/**
 * What the page offers to do to a machine, in display order. Update, Publish and Unpublish each
 * start a run of devbox up, so none is offered while the machine has a run going or is setting
 * itself up. A public machine that takes nothing from the hub can be unpublished at Cloudflare
 * alone, which starts no run. Reboot is offered where the machine's devboxd allows it and the
 * machine is online.
 */
export const eligibleActions = (
  machine: Machine,
  latest: string | null,
  cloudflare: Cloudflare | null
) => {
  const list: MachineAction[] = [];
  const free = !isSettingUp(machine);

  if (free && needsUpdate(machine, latest) && machine.spoke === "trusted") {
    list.push("update");
  }

  if (canPair(machine)) {
    list.push("pair");
  }

  if (free && canPublish(machine, cloudflare)) {
    list.push("publish");
  } else if (free && canUnpublish(machine, cloudflare)) {
    list.push("unpublish");
  }

  if (
    cloudflare !== null &&
    machine.spoke !== "trusted" &&
    machine.tunnel !== null
  ) {
    list.push("take-down");
  }

  if (allowedOps(machine).has("reboot")) {
    list.push("reboot");
  }

  return list.filter((action) => may(machine.role, ASK_OF[action]));
};

const updateAccepted: ReplyHandler = (name, reply) => ({
  ...ok(
    `Asked ${name} to update. Its version changes here within a few minutes.`
  ),
  run: reply.run ?? null,
});

const sentenceOf = (text: string | null | undefined, fallback: string) => {
  const trimmed = text?.trim() ?? "";

  if (trimmed === "") {
    return fallback;
  }

  return SENTENCE_END.test(trimmed) ? trimmed : `${trimmed}.`;
};

const SHARED_REPLIES = new Map<number, ReplyHandler>([
  [
    HTTP_GATEWAY_TIMEOUT,
    (name, reply) =>
      fail(
        sentenceOf(reply.error, `${name} did not answer in time. Try again.`)
      ),
  ],
  [HTTP_NOT_FOUND, (name) => fail(`The hub no longer lists ${name}.`)],
  [HTTP_UNAUTHORIZED, () => fail("Your session ended. Sign in again.", true)],
  [
    HTTP_UNAVAILABLE,
    (_name, reply) =>
      fail(sentenceOf(reply.error, "The hub is not set up to do that yet.")),
  ],
]);

const refusedReplies = (fallback: (name: string) => string) =>
  [
    HTTP_BAD_REQUEST,
    HTTP_FORBIDDEN,
    HTTP_NOT_FOUND,
    HTTP_CONFLICT,
    HTTP_SERVER_ERROR,
    HTTP_BAD_GATEWAY,
    HTTP_GATEWAY_TIMEOUT,
  ].map(
    (status) =>
      [
        status,
        (name: string, reply: ActionReply) =>
          fail(sentenceOf(reply.error, fallback(name))),
      ] as const
  );

const choicesOf = (reply: ActionReply) => {
  if (reply.accounts !== null && reply.accounts !== undefined) {
    return { options: reply.accounts, what: "account" } satisfies Choices;
  }

  if (reply.zones !== null && reply.zones !== undefined) {
    return { options: reply.zones, what: "zone" } satisfies Choices;
  }

  return null;
};

const OLD_HUB = fail(
  "This hub cannot do that from the page. Update devbox on the hub machine."
);

const applyAccepted: ReplyHandler = (name, reply) => ({
  ...ok(
    `${name} is setting itself up. The boxes here follow within about a minute.`
  ),
  run: reply.run ?? null,
});

export const HUB_ACTIONS = {
  apply: {
    busyLabel: "Applying…",
    confirm: null,
    label: "Apply",
    mayHave: mayHaveRun,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/apply`,
    replies: new Map<number, ReplyHandler>([
      [HTTP_ACCEPTED, applyAccepted],
      [
        HTTP_BAD_GATEWAY,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} refused the change or did not answer.`
            )
          ),
      ],
      [
        HTTP_BAD_REQUEST,
        (_name, reply) =>
          fail(
            sentenceOf(reply.error, "The hub did not accept those choices.")
          ),
      ],
      [
        HTTP_CONFLICT,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} is not ready to take a change from this hub.`
            )
          ),
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the change.")),
      ],
      [HTTP_OK, applyAccepted],
      [HTTP_TOO_LARGE, () => fail("The hub did not accept those choices.")],
    ]),
    sending: (name) => `Asking ${name} to change what it has…`,
    ttlMs: null,
  },
  connect: {
    busyLabel: "Connecting…",
    confirm: null,
    label: "Connect",
    mayHave: () => "it may have saved the token. Try again to make sure.",
    method: "PUT",
    path: () => "/api/cloudflare",
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_BAD_GATEWAY,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "Cloudflare did not accept the token.")),
      ],
      [
        HTTP_BAD_REQUEST,
        () => fail("That does not look like a Cloudflare API token."),
      ],
      [
        HTTP_CONFLICT,
        (_name, reply) => {
          const choices = choicesOf(reply);

          if (choices === null) {
            return fail(
              sentenceOf(reply.error, "The token does not see one zone to use.")
            );
          }

          return {
            ...fail(
              `The token sees more than one ${choices.what}. Pick one, then paste the token again.`
            ),
            choices,
          };
        },
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the request.")),
      ],
      [HTTP_NOT_FOUND, () => OLD_HUB],
      [
        HTTP_OK,
        (_name, reply) =>
          ok(
            reply.zone === null || reply.zone === undefined
              ? "Connected to Cloudflare."
              : connectedSentence({
                  kind: reply.kind ?? "token",
                  zone: reply.zone,
                })
          ),
      ],
      [
        HTTP_TOO_LARGE,
        () => fail("That is longer than a Cloudflare API token."),
      ],
    ]),
    sending: () => "Checking the token with Cloudflare…",
    ttlMs: null,
  },
  copy: {
    busyLabel: "Copying…",
    confirm: null,
    label: "Copy",
    mayHave: mayHaveRun,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/copy`,
    replies: new Map<number, ReplyHandler>([
      ...refusedReplies((name) => `${name} did not take the copy.`),
      [
        HTTP_ACCEPTED,
        (name, reply) => ({
          ...ok(`${name} is adding what it lacks.`),
          run: reply.run ?? null,
        }),
      ],
      [HTTP_TOO_LARGE, () => fail("The hub did not accept that much at once.")],
    ]),
    sending: (name) => `Asking ${name} to add what it lacks…`,
    ttlMs: null,
  },
  disconnect: {
    busyLabel: "Disconnecting…",
    confirm: () =>
      "Machines that are public stay public, but the hub can no longer publish or unpublish.",
    label: "Disconnect",
    mayHave: () =>
      "it may have forgotten its Cloudflare login. Try again to make sure.",
    method: "DELETE",
    path: () => "/api/cloudflare",
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the request.")),
      ],
      [HTTP_NO_CONTENT, () => ok("The hub forgot its Cloudflare login.")],
      [HTTP_NOT_FOUND, () => OLD_HUB],
    ]),
    sending: () => "Forgetting the Cloudflare login…",
    ttlMs: null,
  },
  forget: {
    busyLabel: "Forgetting…",
    confirm: (name) => removalWords("forget", name),
    label: "Forget on the hub only",
    mayHave: (name) => `it may have forgotten ${name}. Try again to make sure.`,
    method: "DELETE",
    path: (name) => `/api/machines/${encodeURIComponent(name)}`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the request.")),
      ],
      [HTTP_NO_CONTENT, (name) => ok(`The hub forgot ${name}.`)],
    ]),
    sending: (name) => `Forgetting ${name}…`,
    ttlMs: null,
  },
  pair: {
    busyLabel: "Pairing…",
    confirm: null,
    label: "Pair this device",
    mayHave: null,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/pair`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_BAD_GATEWAY,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} refused the pairing request or did not answer.`
            )
          ),
      ],
      [
        HTTP_CONFLICT,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} does not trust this hub for pairing.`
            )
          ),
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the pairing request.")),
      ],
      [
        HTTP_OK,
        (_name, reply) => {
          const valid = safeLink(reply.url);

          return valid === null
            ? fail("The hub answered without a pairing link.")
            : ok("Pairing link, good for 15 minutes.", valid);
        },
      ],
    ]),
    sending: (name) => `Asking ${name} for a pairing link…`,
    ttlMs: PAIR_TTL_MS,
  },
  publish: {
    busyLabel: "Publishing…",
    confirm: (name, zone) =>
      `This puts T3 Code on ${name} on the internet at ${tunnelHostname(name, zone ?? "")}. Its sign-in page becomes public.`,
    label: "Publish",
    mayHave: mayHaveRun,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/tunnel`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_ACCEPTED,
        (name, reply) => {
          const valid = safeLink(reply.url);

          return ok(
            valid === null
              ? `Asked ${name} to go public. It can take a minute.`
              : `Asked ${name} to go public at ${valid}. It can take a minute.`
          );
        },
      ],
      [
        HTTP_BAD_GATEWAY,
        (name, reply) =>
          fail(
            stepFailure(
              "Publishing",
              name,
              reply,
              `Could not publish ${name}. Cloudflare or the machine did not answer.`
            )
          ),
      ],
      [
        HTTP_CONFLICT,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} is not ready to be published from this hub.`
            )
          ),
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the publish request.")),
      ],
    ]),
    sending: (name) => `Asking ${name} to go public…`,
    ttlMs: null,
  },
  reboot: {
    busyLabel: "Rebooting…",
    confirm: (name) =>
      `Reboot ${name}? Every program on it stops, agent sessions included, and it is offline until it starts again.`,
    label: "Reboot",
    mayHave: (name) =>
      `${name} may be rebooting. It shows as offline until it is back.`,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/reboot`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_ACCEPTED,
        (name) =>
          ok(
            `${name} reboots in a moment. It shows as offline here until it starts again.`
          ),
      ],
      ...refusedReplies((name) => `${name} did not take the reboot.`),
    ]),
    sending: (name) => `Asking ${name} to reboot…`,
    ttlMs: null,
  },
  remove: {
    busyLabel: "Removing…",
    confirm: (name) => removalWords("remove", name),
    label: "Remove from hub",
    mayHave: (name) =>
      `${name} may have left this hub. Try again to make sure.`,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/leave`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_BAD_GATEWAY,
        (name, reply) =>
          fail(sentenceOf(reply.error, `${name} did not leave this hub.`)),
      ],
      [
        HTTP_CONFLICT,
        (name, reply) =>
          fail(
            sentenceOf(reply.error, `${name} cannot leave this hub right now.`)
          ),
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the request.")),
      ],
      [HTTP_OK, (name) => ok(`${name} left this hub.`)],
    ]),
    sending: (name) => `Asking ${name} to leave this hub…`,
    ttlMs: null,
  },
  "take-down": {
    busyLabel: "Unpublishing…",
    confirm: (name) =>
      `This deletes the address and the tunnel of ${name} at Cloudflare, so the address leads nowhere. ${name} is not told, and keeps trying the tunnel. While ${name} takes requests from this hub, use Unpublish on its own page.`,
    label: "Unpublish at Cloudflare only",
    mayHave: (name) =>
      `it may have taken down the address of ${name}. Try again to make sure.`,
    method: "DELETE",
    path: (name) => `/api/cloudflare/tunnels/${encodeURIComponent(name)}`,
    replies: new Map<number, ReplyHandler>([
      ...refusedReplies(
        (name) => `The hub did not take down the address of ${name}.`
      ),
      [HTTP_NO_CONTENT, (name) => ok(`${name}'s address is off the internet.`)],
    ]),
    sending: (name) => `Deleting the address of ${name} at Cloudflare…`,
    ttlMs: null,
  },
  unpublish: {
    busyLabel: "Unpublishing…",
    confirm: (name) =>
      `This takes ${name} off the internet. Devices paired through that address stop working.`,
    label: "Unpublish",
    mayHave: mayHaveRun,
    method: "DELETE",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/tunnel`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_BAD_GATEWAY,
        (name, reply) =>
          fail(
            stepFailure(
              "Unpublishing",
              name,
              reply,
              `Could not unpublish ${name}. Cloudflare or the machine did not answer.`
            )
          ),
      ],
      [
        HTTP_CONFLICT,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} is not ready to be unpublished from this hub.`
            )
          ),
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(
            sentenceOf(reply.error, "The hub refused the unpublish request.")
          ),
      ],
      [HTTP_NO_CONTENT, (name) => ok(`Asked ${name} to leave the internet.`)],
    ]),
    sending: (name) => `Asking ${name} to leave the internet…`,
    ttlMs: null,
  },
  update: {
    busyLabel: "Updating…",
    confirm: (name) =>
      `This restarts T3 Code on ${name} and stops the agents running there.`,
    label: "Update",
    mayHave: mayHaveRun,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/update`,
    replies: new Map<number, ReplyHandler>([
      [HTTP_ACCEPTED, updateAccepted],
      [
        HTTP_BAD_GATEWAY,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} refused the update or did not answer.`
            )
          ),
      ],
      [
        HTTP_CONFLICT,
        (name, reply) =>
          fail(
            sentenceOf(
              reply.error,
              `${name} is not ready to take an update from this hub.`
            )
          ),
      ],
      [
        HTTP_FORBIDDEN,
        (_name, reply) =>
          fail(sentenceOf(reply.error, "The hub refused the update request.")),
      ],
      [HTTP_OK, updateAccepted],
    ]),
    sending: (name) => `Asking ${name} to update…`,
    ttlMs: null,
  },
  updates: {
    busyLabel: "Starting…",
    confirm: (name) =>
      `Install security updates on ${name}? A service they touch may restart while they install.`,
    label: "Install security updates",
    mayHave: (name) =>
      `${name} may have started its security updates. The journal of devbox-updates.service on it shows whether it did.`,
    method: "POST",
    path: (name) => `/api/machines/${encodeURIComponent(name)}/updates`,
    replies: new Map<number, ReplyHandler>([
      [
        HTTP_ACCEPTED,
        (name) =>
          ok(
            `${name} is installing its security updates. The journal of devbox-updates.service on it shows how they go.`
          ),
      ],
      ...refusedReplies(
        (name) => `${name} did not start its security updates.`
      ),
    ]),
    sending: (name) => `Asking ${name} to install its security updates…`,
    ttlMs: null,
  },
} satisfies Record<HubAction, ActionSpec>;

export const describeActionReply = (
  action: HubAction,
  name: string,
  status: number | null,
  reply: ActionReply = {}
) => {
  if (status === null) {
    return fail("The hub is not answering.");
  }

  const spec: ActionSpec = HUB_ACTIONS[action];

  const handler = spec.replies.get(status) ?? SHARED_REPLIES.get(status);

  if (handler !== undefined) {
    return handler(name, reply);
  }

  return fail(sentenceOf(reply.error, garbled(spec.mayHave?.(name))));
};

interface ApplyRequest {
  readonly agents: readonly string[];
  readonly apps: readonly string[];
  readonly tools: readonly string[];
  readonly skills?: readonly SkillRef[];
}

export interface ConnectRequest {
  account?: string;
  token: string;
  zone?: string;
}

const send = async (
  action: HubAction,
  name: string,
  request: FetchLike,
  body?: ApplyRequest | ConnectRequest | CopyAsk
) => {
  const spec = HUB_ACTIONS[action];

  const init: RequestInit = {
    cache: "no-store",
    method: spec.method,
    signal: AbortSignal.timeout(WAIT_MS[action]),
  };

  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }

  try {
    const response = await request(spec.path(name), init);

    if (response.status === HTTP_NO_CONTENT) {
      return describeActionReply(action, name, response.status);
    }

    const parsed = replyBodySchema.safeParse(
      await response.json().catch(unreadable)
    );

    return describeActionReply(
      action,
      name,
      response.status,
      parsed.success ? parsed.data : {}
    );
  } catch (error) {
    return gaveUp(error)
      ? fail(late(spec.mayHave?.(name)))
      : describeActionReply(action, name, null);
  }
};

export const requestAction = async (
  action: Exclude<HubAction, SetupAction | "connect">,
  name: string,
  request: FetchLike = askOnce
) => await send(action, name, request);

/** Asks the hub to have the machine `name` set itself up with exactly these agents, apps, tools and skills. */
export const requestApply = async (
  name: string,
  body: ApplyRequest,
  request: FetchLike = askOnce
) => await send("apply", name, request, body);

/** Asks the hub to have the machine `name` add what another one has, and take nothing off. */
export const requestCopy = async (
  name: string,
  ask: CopyAsk,
  request: FetchLike = askOnce
) => await send("copy", name, request, ask);

type EnrollOutcome =
  | {
      readonly code: string;
      readonly expiresAt: string;
      readonly name: string;
      readonly ok: true;
    }
  | {
      readonly message: string;
      readonly ok: false;
      readonly signedOut: boolean;
    };

const enrolledSchema = z.object({
  code: z.string().min(1),
  expiresAt: z.string(),
  name: z.string(),
});

const notEnrolled = (message: string, signedOut = false) =>
  ({ message, signedOut, ok: false }) satisfies EnrollOutcome;

/** Asks the hub for a one-time code that lets the machine `name` join it. */
export const requestEnroll = async (
  name: string,
  request: FetchLike = askOnce
) => {
  try {
    const response = await request("/api/enroll", {
      body: JSON.stringify({ name }),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.enroll),
    });

    if (response.status === HTTP_UNAUTHORIZED) {
      return notEnrolled("Your session ended. Sign in again.", true);
    }

    if (response.status === HTTP_BAD_REQUEST) {
      return notEnrolled(
        "That is not a machine name. Use letters, digits, dots and dashes."
      );
    }

    const answer: unknown = await response.json().catch(unreadable);
    const enrolled = enrolledSchema.safeParse(answer);

    if (response.status !== HTTP_CREATED || !enrolled.success) {
      const reply = replyBodySchema.safeParse(answer);

      return notEnrolled(sentenceOf(reply.data?.error, garbled()));
    }

    return { ...enrolled.data, ok: true } satisfies EnrollOutcome;
  } catch (error) {
    return notEnrolled(noAnswer(error));
  }
};

export const requestConnect = async (
  connect: ConnectRequest,
  request: FetchLike = askOnce
) => await send("connect", "", request, connect);
