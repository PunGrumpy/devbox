import { Effect, Option, Schema } from "effect";

import { forgetCloudflare } from "./cloudflare-auth.ts";
import { ApiToken, saveToken } from "./cloudflare.ts";
import type { PickOne } from "./cloudflare.ts";
import { json, refuse } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";

/** A request that saves or forgets the hub's Cloudflare login. */
export type CloudflareAsk =
  | {
      readonly ask: "connect";
      readonly token: string;
      readonly account: Option.Option<string>;
      readonly zone: Option.Option<string>;
    }
  | { readonly ask: "disconnect" };

export const CLOUDFLARE_PATH = "/api/cloudflare";

/** Room for the longest token devbox takes, an account id and a domain. */
export const MAX_CLOUDFLARE_BYTES = 2048;

const Connect = Schema.fromJsonString(
  Schema.Struct({
    token: ApiToken,
    account: Schema.optional(Schema.String),
    zone: Schema.optional(Schema.String),
  })
);

/**
 * `PUT /api/cloudflare` saves an API token as the hub's Cloudflare login and `DELETE` forgets
 * it. The caller is already logged in. The reply when the request is not one of those, or what
 * to ask.
 */
export const cloudflareAsk = (request: HubRequest) => {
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

/** Saves or forgets the hub's Cloudflare login, the same on a machine and on Cloudflare. */
export const answerCloudflare = (asked: CloudflareAsk) =>
  asked.ask === "connect" ? connect(asked) : disconnect;
