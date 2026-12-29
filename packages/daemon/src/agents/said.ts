import type { T3ThreadStatus } from "@devbox/machine/vitals.ts";
import { DateTime, Option, Schema } from "effect";

/** What an agent is at, or null where the one that was asked does not know. */
export type Status = T3ThreadStatus | null;

/** What an agent or the app it runs in says of it. The folder stays on the machine. */
export interface Said {
  readonly title: string | null;
  readonly status: Status;
  /** When its status last changed, as an ISO time. */
  readonly updatedAt: string | null;
}

/** An account's home, and what a report calls the account, or null for the usual one. */
export interface AgentHome {
  readonly dir: string;
  readonly account: string | null;
}

/** The `items` that read as `schema`, so one of a newer kind costs none of the others. */
export const readable = <A>(
  schema: Schema.Decoder<A>,
  items: readonly unknown[]
) =>
  items.flatMap((item) =>
    Option.toArray(Schema.decodeUnknownOption(schema)(item))
  );

/** `ms` as an ISO time, or null for a number that is no time. */
export const isoOf = (ms: number | null | undefined) =>
  Option.getOrNull(
    Option.map(
      Option.flatMap(Option.fromNullishOr(ms), DateTime.make),
      DateTime.formatIso
    )
  );
