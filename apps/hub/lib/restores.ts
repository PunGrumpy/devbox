import type { RestoreAsked } from "@/lib/database-ops";
import type { DatabaseName } from "@/lib/databases";

const asked = new Map<string, RestoreAsked>();

const keyOf = ({ machine, name }: DatabaseName) => `${machine}/${name}`;

/**
 * Keeps what this page asked a new database to be made from. A machine reports only that a restore
 * failed, never of which dump, so this lets the same one be asked for again until the page closes.
 */
export const rememberRestore = (
  database: DatabaseName,
  restore: RestoreAsked
) => {
  asked.set(keyOf(database), restore);
};

/** What this page asked `database` to be made from, or null when it asked for none. */
export const restoreOf = (database: DatabaseName) =>
  asked.get(keyOf(database)) ?? null;
