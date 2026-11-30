import { Option, Schema } from "effect";

import { PAIR_MS } from "../spoke/signed.ts";
import type { Do } from "../spoke/signed.ts";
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
};

const MACHINE_PATH =
  /^\/api\/machines\/(?<name>[^/]+)\/(?<last>update|pair|tunnel)$/u;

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

const TUNNELS: ReadonlySet<Action> = new Set(["tunnel", "untunnel"]);

/**
 * The one step every request for a machine passes: the caller is logged in, the machine exists,
 * and its spoke trusts this hub. A tunnel also needs a Cloudflare login and the machine's
 * Tailscale address. The reply when it does not, or the machine.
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

  if (TUNNELS.has(wanted.action)) {
    if (snapshot.cloudflare === null) {
      return NO_LOGIN;
    }

    if (machine.tailscale === null || machine.tailscale.ip === "") {
      return refuse(
        409,
        `${machine.name} has no Tailscale address for a tunnel to reach.`
      );
    }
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

/** An action a spoke answers by itself, with no Cloudflare step around it. */
export type SpokeAction = Extract<Action, "update" | "pair">;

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
};

/** The page's reply to a spoke's answer: the body of a 2xx answer, or none for anything else. */
export const spokeReply = (
  action: SpokeAction,
  name: string,
  answered: Option.Option<string>
) => {
  const rule = SPOKE_ACTIONS[action];

  return Option.getOrElse(Option.flatMap(answered, rule.took), () =>
    refuse(502, rule.failed(name))
  );
};
