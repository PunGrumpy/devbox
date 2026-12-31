import { holdsWords, isNoted, isOdd, oddPlaces } from "@/lib/setups-view";
import type { ThingRow } from "@/lib/setups-view";

import type { ThingKind } from "../../../packages/machine/src/setup";

/** What the list of a setup shows: all of it, what is not the same on every machine, or one kind. */
export type Shown = "account" | "all" | "differs" | "skill";

/** What of the list a person asked to see. */
export interface Picking {
  /** The machine whose differences alone the list shows, or null for all. */
  readonly on: string | null;
  readonly query: string;
  readonly shown: Shown;
}

export const ALL: Picking = { on: null, query: "", shown: "all" };

const isShown = (row: ThingRow, shown: Shown) => {
  if (shown === "all") {
    return true;
  }

  return shown === "differs" ? isOdd(row) : row.thing.kind === shown;
};

const isOddOn = (row: ThingRow, machine: string) =>
  [...oddPlaces(row).values()].some((names) => names.includes(machine)) ||
  row.places.some((place) => place.machine === machine && isNoted(place));

/** What a person can choose the list to show, with how many each has. */
export const shownOptions = (rows: readonly ThingRow[], isShared: boolean) => {
  const odd = rows.filter(isOdd).length;

  const count = (kind: ThingKind) =>
    rows.filter(({ thing }) => thing.kind === kind).length;

  const options: { count: number; key: Shown; label: string }[] = [
    { count: rows.length, key: "all", label: "All" },
    { count: odd, key: "differs", label: "Differs" },
    { count: count("account"), key: "account", label: "Accounts" },
    { count: count("skill"), key: "skill", label: "Skills" },
  ];

  return options.filter(
    ({ key }) => key !== "differs" || (isShared && odd > 0)
  );
};

const holds = ({ thing }: ThingRow, query: string) =>
  query === "" || holdsWords(thing, query);

/** The rows that `picking` leaves. */
export const pickedRows = (
  rows: readonly ThingRow[],
  { on, query, shown }: Picking
) =>
  rows.filter(
    (row) =>
      isShown(row, shown) &&
      (on === null || isOddOn(row, on)) &&
      holds(row, query.trim())
  );
