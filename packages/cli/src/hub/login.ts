import { Result, Schema } from "effect";

import type { Role } from "./roles.ts";

/** The GitHub account the page is signed in as. */
export interface GitHubUser {
  /** The numeric GitHub user id. */
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly image: string | null;
}

/**
 * How a guest stands with asking to join: the hub takes no requests, they may ask, they wait for an
 * answer, or an owner said no to them or took them out.
 */
export type Standing = "closed" | "open" | "sent" | "refused";

/**
 * Who a request is from, which only the gate says. Nobody can sign in while the hub has no valid
 * GitHub sign-in settings. A guest is signed in to GitHub and has no role on the hub, so all they may
 * do is take an invite and ask to join.
 */
export type Caller =
  | { readonly kind: "not-set-up" }
  | { readonly kind: "signed-out" }
  | {
      readonly kind: "guest";
      readonly user: GitHubUser;
      readonly request: Standing;
    }
  | {
      readonly kind: "signed-in";
      readonly user: GitHubUser;
      readonly role: Role;
    };

/** A request as it reaches the hub, with header names in lower case. */
export interface Received {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
  /** The body, empty when the hub did not read it, or null when it was longer than the hub reads. */
  readonly body: string | null;
}

/** A request once the gate has said who it is from. */
export interface HubRequest extends Received {
  readonly caller: Caller;
}

export interface Reply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | Uint8Array;
}

type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

export const json = (
  status: number,
  body: { readonly [key: string]: Json },
  headers: Record<string, string> = {}
) =>
  ({
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      ...headers,
    },
    body: `${JSON.stringify(body)}\n`,
  }) satisfies Reply;

/** Tells whether what is asked is one of `asks`. */
export const asksOf = <Asked extends { readonly ask: string }>(
  ...asks: readonly Asked["ask"][]
) => {
  const known: ReadonlySet<string> = new Set(asks);

  return (asked: { readonly ask: string }): asked is Asked =>
    known.has(asked.ask);
};

export const refuse = (
  status: number,
  error: string,
  headers?: Record<string, string>
) => json(status, { error }, headers);

const STRICT = { onExcessProperty: "error" } as const;

/** What a request's body holds, or the reply that says what is `wanted` in it. */
export const sentIn = <A, E>(
  { body }: Pick<HubRequest, "body">,
  schema: Schema.Codec<A, E>,
  wanted: string
) =>
  body === null
    ? Result.fail(
        refuse(413, "The hub does not read that much.", { connection: "close" })
      )
    : Result.fromOption(Schema.decodeUnknownOption(schema)(body, STRICT), () =>
        refuse(400, wanted)
      );

const BEARER = /^Bearer (?<token>\S+)$/u;

/** The token a request carries as `Authorization: Bearer <token>`, or undefined. */
export const bearerOf = (request: Pick<Received, "headers">) =>
  BEARER.exec(request.headers.authorization ?? "")?.groups?.token;

/** Whether a human may use the hub: only one signed in, whom the hub gives a role, may. */
export const signedIn = (request: HubRequest) =>
  request.caller.kind === "signed-in";

/** What a human is told while the hub has no valid GitHub sign-in settings. */
export const NOT_SET_UP = "GitHub sign-in is not set up on this hub.";

const NOT_SIGNED_IN = {
  "not-set-up": NOT_SET_UP,
  "signed-out": "Sign in with GitHub.",
  guest: "This GitHub account may not use this hub.",
  "signed-in": "Sign in with GitHub.",
} satisfies Readonly<Record<Caller["kind"], string>>;

/** The reply to a human route for a caller who may not use the hub. */
export const signedOut = ({ caller }: Pick<HubRequest, "caller">) =>
  refuse(401, NOT_SIGNED_IN[caller.kind]);

/**
 * A browser names the page that sent a request in `Origin`. A request that changes something is
 * taken only from the hub's own page, or from a client that is not a browser and sends none.
 *
 * A proxy in front of the hub, such as the page's dev server, asks under its own name for the hub
 * and puts the name the browser asked in `X-Forwarded-Host`. A page on another site cannot set that
 * header, because the browser would first ask the hub's leave, which this check refuses.
 */
export const crossSite = (request: Received) => {
  const { origin } = request.headers;
  const forwarded = request.headers["x-forwarded-host"]?.split(",")[0]?.trim();

  const host =
    forwarded === undefined || forwarded === ""
      ? request.headers.host
      : forwarded;

  if (request.method === "GET" || origin === undefined) {
    return false;
  }

  if (host === undefined || !URL.canParse(origin)) {
    return true;
  }

  return new URL(origin).host.toLowerCase() !== host.toLowerCase();
};

const signInWay = ({ caller }: HubRequest) =>
  json(200, {
    signIn: caller.kind === "not-set-up" ? "not-set-up" : "ready",
    user:
      caller.kind === "signed-in"
        ? { ...caller.user, role: caller.role }
        : null,
    guest:
      caller.kind === "guest"
        ? { ...caller.user, request: caller.request }
        : null,
  });

/**
 * `/api/login`, which needs no login: whether this hub can sign anyone in, and who the request is
 * signed in as. `guest` is a GitHub account the hub gives no role.
 */
export const loginRoute = (request: HubRequest) =>
  request.method === "GET"
    ? signInWay(request)
    : refuse(405, "Use GET.", { allow: "GET" });
