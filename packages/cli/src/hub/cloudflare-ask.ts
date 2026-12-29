import { Effect, Option, Schema } from "effect";
import type { Semaphore } from "effect";

import { decodedName } from "./act.ts";
import { forgetCloudflare } from "./cloudflare-auth.ts";
import { ApiToken, saveToken } from "./cloudflare.ts";
import type { PickOne } from "./cloudflare.ts";
import { json, refuse } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import { takeDown } from "./tunnel.ts";

/** A request that saves or forgets the hub's Cloudflare login, or takes down what it made there. */
export type CloudflareAsk =
  | {
      readonly ask: "connect";
      readonly token: string;
      readonly account: Option.Option<string>;
      readonly zone: Option.Option<string>;
    }
  | { readonly ask: "disconnect" }
  | { readonly ask: "take-down"; readonly name: string };

export const CLOUDFLARE_PATH = "/api/cloudflare";

const TUNNEL_PATH = /^\/api\/cloudflare\/tunnels\/(?<name>[^/]+)$/u;

/** Whether a path is the hub's Cloudflare login or one of the tunnels it made. */
export const isCloudflare = (pathname: string) =>
  pathname === CLOUDFLARE_PATH || TUNNEL_PATH.test(pathname);

/** Room for the longest token devbox takes, an account id and a domain. */
export const MAX_CLOUDFLARE_BYTES = 2048;

const Connect = Schema.fromJsonString(
  Schema.Struct({
    token: Schema.String,
    account: Schema.optional(Schema.String),
    zone: Schema.optional(Schema.String),
  })
);

const isApiToken = Schema.is(ApiToken);

const takeDownAsk = (method: string, raw: string) => {
  if (method !== "DELETE") {
    return refuse(405, "Use DELETE.", { allow: "DELETE" });
  }

  return Option.match(decodedName(raw), {
    onNone: () => refuse(404, "No machine has that name."),
    onSome: (name) => ({ ask: "take-down", name }) satisfies CloudflareAsk,
  });
};

/**
 * `PUT /api/cloudflare` saves an API token as the hub's Cloudflare login and `DELETE` forgets
 * it. `DELETE /api/cloudflare/tunnels/<name>` takes down what the hub made for a name. The caller
 * is already logged in. The reply when the request is not one of those, or what to ask.
 */
export const cloudflareAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const name = TUNNEL_PATH.exec(pathname)?.groups?.name;

  if (name !== undefined) {
    return takeDownAsk(request.method, name);
  }

  if (request.method === "DELETE") {
    return { ask: "disconnect" } satisfies CloudflareAsk;
  }

  if (request.method !== "PUT") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  if (request.body === null) {
    return refuse(413, "A Cloudflare API token is not that long.", {
      connection: "close",
    });
  }

  const sent = Schema.decodeUnknownOption(Connect)(request.body, {
    onExcessProperty: "error",
  });

  if (Option.isNone(sent)) {
    return refuse(
      400,
      'Send {"token": "<Cloudflare API token>"}, with "account" and "zone" when the token sees more than one.'
    );
  }

  const { token, account, zone } = sent.value;

  if (!isApiToken(token)) {
    return refuse(
      400,
      "A token has no spaces and is at most 1024 characters. Copy it from Cloudflare again."
    );
  }

  return {
    token,
    ask: "connect",
    account: Option.fromUndefinedOr(account),
    zone: Option.fromUndefinedOr(zone),
  } satisfies CloudflareAsk;
};

const pickSentence = ({ what, choices, named }: PickOne) => {
  if (named !== undefined) {
    return `The token sees no ${what} ${named}.`;
  }

  if (choices.length === 0) {
    return `The token sees no ${what}. Give it access to the ${what} that holds your domain.`;
  }

  return `The token sees ${choices.length} ${what}s. Name one as "${what}".`;
};

const connect = (asked: Extract<CloudflareAsk, { ask: "connect" }>) =>
  saveToken(asked.token, asked).pipe(
    Effect.map(({ zone }) => json(200, { zone, kind: "token" })),
    Effect.catchTags({
      PickOne: (pick) =>
        Effect.succeed(
          json(409, {
            error: pickSentence(pick),
            [pick.what === "account" ? "accounts" : "zones"]: pick.choices,
          })
        ),
      CloudflareFailed: (error) => Effect.succeed(refuse(502, error.message)),
    })
  );

const NO_CONTENT: Reply = {
  status: 204,
  headers: { "cache-control": "no-store" },
  body: "",
};

const disconnect = forgetCloudflare.pipe(
  Effect.as(NO_CONTENT),
  Effect.catchTag("CloudflareFailed", () =>
    Effect.succeed(
      refuse(500, "The hub could not delete its Cloudflare login.")
    )
  )
);

/**
 * Saves or forgets the hub's Cloudflare login, or takes down what it made there, the same on a
 * machine and on Cloudflare. A publish and an unpublish hold `tunnels` too.
 */
export const answerCloudflare = (
  asked: CloudflareAsk,
  tunnels: Semaphore.Semaphore
) => {
  if (asked.ask === "take-down") {
    return tunnels.withPermits(1)(takeDown(asked.name));
  }

  return asked.ask === "connect" ? connect(asked) : disconnect;
};
