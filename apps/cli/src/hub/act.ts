import { Option, Result, Schema } from "effect";

import { AGENT_IDS } from "../machine/agent-list.ts";
import { APP_IDS } from "../machine/app-list.ts";
import { okBody } from "../machine/http.ts";
import type { Answer } from "../machine/http.ts";
import { TOOL_IDS } from "../machine/tool-list.ts";
import { ALREADY_RUNNING, NOT_RECORDED, PAIR_MS } from "../spoke/signed.ts";
import type { Do, Fields } from "../spoke/signed.ts";
import { json, LOGGED_OUT, loggedIn, refuse } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import type { Machine, Snapshot } from "./snapshot.ts";

export type Action = Do;

interface Methods {
  readonly [method: string]: Action;
}

interface MethodsByPath {
  readonly [last: string]: Methods;
}

const PATHS: MethodsByPath = {
  update: { POST: "update" },
  pair: { POST: "pair" },
  tunnel: { POST: "tunnel", DELETE: "untunnel" },
  apply: { POST: "apply" },
};

const MACHINE_PATH =
  /^\/api\/machines\/(?<name>[^/]+)\/(?<last>update|pair|tunnel|apply)$/u;

const decoded = Option.liftThrowable(decodeURIComponent);

/**
 * The machine a path names, the action its method asks for (undefined for a method the path does
 * not take), and the methods it takes. Undefined when the path names no machine.
 */
export const machineAction = (pathname: string, method: string) => {
  const groups = MACHINE_PATH.exec(pathname)?.groups;
  const methods = groups?.last === undefined ? undefined : PATHS[groups.last];

  if (groups?.name === undefined || methods === undefined) {
    return;
  }

  const action = Object.hasOwn(methods, method) ? methods[method] : undefined;
  const allow = Object.keys(methods).join(", ");

  return {
    name: Option.getOrUndefined(decoded(groups.name)),
    action,
    allow,
  };
};

export const NO_LOGIN = refuse(
  409,
  "The hub has no Cloudflare login. Connect one under Settings on the hub page, or run devbox hub cloudflare token."
);

/** Publishing a machine or taking it off the internet, which needs a Cloudflare login. */
export const TUNNELS: ReadonlySet<Action> = new Set(["tunnel", "untunnel"]);

/**
 * The one step every request for a machine passes: the caller is logged in, the machine exists,
 * and its spoke trusts this hub. A tunnel also needs a Cloudflare login. The reply when it does
 * not, or the machine.
 */
export const admit = (
  request: HubRequest,
  wanted: { readonly name: string | undefined; readonly action: Action },
  snapshot: Snapshot & {
    readonly cloudflare: { readonly zone: string } | null;
  },
  token: string,
  now: number
) => {
  if (!loggedIn(request, token, now)) {
    return LOGGED_OUT;
  }

  const named = snapshot.machines.filter((m) => m.name === wanted.name);

  if (named.length === 0) {
    return refuse(404, "No machine has that name.");
  }

  const trusted = named.filter((m) => m.spoke === "trusted");

  if (trusted.length !== 1 || trusted[0] === undefined) {
    return refuse(
      409,
      named.some((m) => m.spoke === "untrusted")
        ? `${wanted.name} does not trust this hub's key.`
        : `${wanted.name} has no devbox spoke that answers.`
    );
  }

  const [machine] = trusted;

  if (TUNNELS.has(wanted.action) && snapshot.cloudflare === null) {
    return NO_LOGIN;
  }

  return { ask: wanted.action, machine } satisfies {
    readonly ask: Action;
    readonly machine: Machine;
  };
};

const Paired = Schema.fromJsonString(
  Schema.Struct({
    url: Schema.String.pipe(
      Schema.check(Schema.isPattern(/^https?:\/\/\S+$/u))
    ),
  })
);

/** The most of an apply's body the hub reads. */
export const MAX_APPLY_BYTES = 1024;

const Applying = Schema.fromJsonString(
  Schema.Struct({
    agents: Schema.Array(Schema.Literals(AGENT_IDS)),
    apps: Schema.Array(Schema.Literals(APP_IDS)),
    tools: Schema.Array(Schema.Literals(TOOL_IDS)),
  })
);

const listed = (ids: readonly string[]) =>
  ids.length === 0 ? "none" : [...new Set(ids)].join(",");

/**
 * What the spoke is sent for an action, from the page's body, or the reply that refuses the body. An
 * apply's body names agents, apps and tools from the catalog and nothing else, and any other body is
 * refused before anything is signed.
 */
export const fieldsFor = (action: Action, body: string | null) => {
  if (action !== "apply") {
    return Result.succeed<Fields>({});
  }

  if (body === null) {
    return Result.fail(
      refuse(413, "The hub does not read that much.", { connection: "close" })
    );
  }

  return Option.match(
    Schema.decodeUnknownOption(Applying)(body, { onExcessProperty: "error" }),
    {
      onNone: () =>
        Result.fail(
          refuse(
            400,
            'Send {"agents": [...], "apps": [...], "tools": [...]}, each naming only ids devbox knows.'
          )
        ),
      onSome: ({ agents, apps, tools }) =>
        Result.succeed<Fields>({
          agents: listed(agents),
          apps: listed(apps),
          tools: listed(tools),
        }),
    }
  );
};

/** An action a spoke answers by itself, with no Cloudflare step around it. */
export type SpokeAction = Extract<Action, "update" | "pair" | "apply">;

interface SpokeRule {
  /** How long the hub waits for the spoke's answer to the signed request. */
  readonly timeoutMs: number;
  readonly took: (body: string) => Option.Option<Reply>;
  readonly failed: (name: string) => string;
}

/** What the hub makes of a spoke's answer to each action it answers by itself. */
export const SPOKE_ACTIONS: Readonly<Record<SpokeAction, SpokeRule>> = {
  update: {
    timeoutMs: 5000,
    took: () => Option.some(json(202, { asked: true })),
    failed: (name) => `${name} did not take the update.`,
  },
  pair: {
    timeoutMs: PAIR_MS + 5000,
    took: (body) =>
      Option.map(Schema.decodeUnknownOption(Paired)(body), ({ url }) =>
        json(200, { url })
      ),
    failed: (name) => `${name} gave no pairing link.`,
  },
  apply: {
    timeoutMs: 5000,
    took: () => Option.some(json(202, { asked: true })),
    failed: (name) => `${name} did not take the change.`,
  },
};

const Refused = Schema.fromJsonString(Schema.Struct({ error: Schema.String }));

const UNKNOWN_TO_AN_OLDER_SPOKE = "this spoke does not do that";

const BAD_REQUEST = 400;

const CONFLICT = 409;

const refusedWith = (
  answered: Option.Option<Answer>,
  status: number,
  error: string
) =>
  Option.exists(
    answered,
    (a) =>
      a.status === status &&
      Option.exists(
        Schema.decodeUnknownOption(Refused)(a.body),
        (r) => r.error === error
      )
  );

const KNOWN_REFUSALS = [
  {
    status: BAD_REQUEST,
    error: UNKNOWN_TO_AN_OLDER_SPOKE,
    say: (name: string) =>
      `${name} runs an older devbox. Update it, then try again.`,
  },
  {
    status: CONFLICT,
    error: ALREADY_RUNNING,
    say: (name: string) =>
      `${name} is already running devbox up. Activity on its page shows how that run goes.`,
  },
  {
    status: CONFLICT,
    error: NOT_RECORDED,
    say: (name: string) =>
      `${name} has no record of how devbox up set it up. Run devbox up on ${name} once, then try again.`,
  },
];

/**
 * The page's reply to a spoke's answer, or to none. A spoke too old for the action, one already
 * running devbox up, and one with no record of how to run it are told apart, each as a 409 in the
 * hub's own words. Any other refusal is the hub's 502, so no text from a spoke reaches the page.
 */
export const spokeReply = (
  action: SpokeAction,
  name: string,
  answered: Option.Option<Answer>
) => {
  const rule = SPOKE_ACTIONS[action];

  const known = KNOWN_REFUSALS.find(({ status, error }) =>
    refusedWith(answered, status, error)
  );

  if (known !== undefined) {
    return refuse(CONFLICT, known.say(name));
  }

  return Option.getOrElse(Option.flatMap(okBody(answered), rule.took), () =>
    refuse(502, rule.failed(name))
  );
};
