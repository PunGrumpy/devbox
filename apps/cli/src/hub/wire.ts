import { Schema } from "effect";

import { ReportFields } from "./fleet.ts";

/**
 * What the hub sends a spoke over its socket. The same two steps as `GET /api/challenge` and
 * `POST /api/do`: ask for a nonce, then send a request signed with it, verbatim.
 */
export const Down = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ id: Schema.String, ask: Schema.Literal("challenge") }),
    Schema.Struct({
      id: Schema.String,
      ask: Schema.Literal("do"),
      body: Schema.String,
      key: Schema.String,
      signature: Schema.String,
    }),
  ])
);

export type Down = typeof Down.Type;

/** A spoke's answer to the `Down` frame with the same id: a nonce, or the reply to a signed request. */
export const Up = Schema.Union([
  Schema.Struct({ id: Schema.String, nonce: Schema.String }),
  Schema.Struct({
    id: Schema.String,
    status: Schema.Number,
    body: Schema.String,
  }),
]);

export type Up = typeof Up.Type;

/** Any frame a spoke sends: its report, each minute, or an answer. */
export const FromSpoke = Schema.fromJsonString(
  Schema.Union([ReportFields, Up])
);

export type FromSpoke = typeof FromSpoke.Type;
