import type { DatabaseDump } from "@devbox/machine/database.ts";
import { Option, Schema } from "effect";

import type { Snapshot } from "../deploy/backing-up.ts";
import { Login } from "./logins.ts";

/** What one project kept in a database at one moment, in the repository. */
export interface Held {
  readonly login: string;
  /** The whole id restic gave it. */
  readonly id: string;
  readonly shortId: string;
  readonly at: string;
}

const isLogin = Schema.is(Login);

/** The dumps among the snapshots of one database, in the same order. */
export const heldIn = (snapshots: readonly Snapshot[]) =>
  snapshots.flatMap(({ id, short_id: shortId, tags, time }) => {
    const login = tags?.find((tag) => isLogin(tag));

    return login === undefined
      ? []
      : ([
          { id, login, shortId, at: new Date(time).toISOString() },
        ] satisfies Held[]);
  });

/**
 * The moments a database can be brought back to, the newest first, from its dumps with the oldest
 * first. A backup dumps each project once, so the last dump before one comes round again ends one.
 */
export const momentsIn = (held: readonly Held[]) => {
  const seen = new Set<string>();
  const moments: DatabaseDump[] = [];

  for (const [i, { at, login, shortId: id }] of held.entries()) {
    seen.add(login);
    const next = held[i + 1];

    if (next === undefined || seen.has(next.login)) {
      moments.push({ at, id });
      seen.clear();
    }
  }

  return moments.toReversed();
};

/**
 * The newest dump of each project that was there when `dump` was made, or none where that is not
 * one of them. A project that could not be dumped then comes with the last one it has.
 */
export const heldAt = (held: readonly Held[], dump: string) => {
  const last =
    dump === "latest"
      ? held.length - 1
      : held.findIndex(({ id }) => id.startsWith(dump));

  return last === -1
    ? Option.none()
    : Option.some({
        id: held[last]?.id ?? dump,
        dumps: [
          ...new Map(
            held.slice(0, last + 1).map((each) => [each.login, each])
          ).values(),
        ],
      });
};
