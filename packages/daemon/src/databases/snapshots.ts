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
 * The moments a database can be brought back to, the newest first. All that one backup dumped is of
 * one moment, the one it began at.
 */
export const momentsIn = (held: readonly Held[]) =>
  [
    ...new Map(held.map(({ at, shortId: id }) => [at, { at, id }])).values(),
  ].toSorted((a, b) => b.at.localeCompare(a.at)) satisfies DatabaseDump[];

/**
 * The newest dump of each project that was there when `dump` was made, or none where that is not
 * one of them. A project that could not be dumped then comes with the last one it has.
 */
export const heldAt = (held: readonly Held[], dump: string) => {
  const inOrder = held.toSorted((a, b) => a.at.localeCompare(b.at));

  const meant =
    dump === "latest"
      ? inOrder.at(-1)
      : inOrder.find(({ id }) => id.startsWith(dump));

  return meant === undefined
    ? Option.none()
    : Option.some({
        id: meant.id,
        dumps: [
          ...new Map(
            inOrder.flatMap((each) =>
              each.at <= meant.at ? [[each.login, each] as const] : []
            )
          ).values(),
        ],
      });
};
