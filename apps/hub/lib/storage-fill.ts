import { roomText } from "@/lib/disk-size";
import type { Machine, Storage } from "@/lib/machines";
import { goesName, goesWords, upper } from "@/lib/storage-brief";
import type { Group } from "@/lib/storage-brief";

const STAYS_NAMES: ReadonlyMap<string, string> = new Map([
  ["cache-folders", "Folders in ~/.cache"],
  ["sessions", "Sessions of agents"],
  ["browsers", "Playwright’s browsers"],
  ["docker", "Docker"],
  ["apt", "Packages apt downloaded"],
  ["journal", "System log"],
]);

/** What any kind is called where it stands alone, and one the page does not know as its machine says it. */
export const kindName = (kind: string) =>
  STAYS_NAMES.get(kind) ?? goesName(kind);

const STATES: ReadonlySet<string> = new Set(["clearing", "looking", "ready"]);

/**
 * What a machine's report comes to: what it is at, else what the last clear came to while that
 * `isShown`, else whether it has a list to clear from.
 */
export const stateOf = (
  { list, state }: Pick<Storage, "list" | "state">,
  { isLooking, isShown }: { isLooking: boolean; isShown: boolean }
) => {
  if (state === "clearing") {
    return "clearing";
  }

  if (!STATES.has(state)) {
    return "unknown";
  }

  if (isShown) {
    return "cleared";
  }

  if (list === null) {
    return isLooking ? "looking" : "unlooked";
  }

  return "ready";
};

/** How a machine's disk is filled: what stays, what goes, what came back with the last clear, and what is free. */
export interface Filled {
  readonly came: number;
  readonly free: number;
  readonly goes: number;
  readonly percent: number;
  readonly stays: number;
  readonly wasPercent: number | null;
}

/** What the last clear came to, where the page shows it. */
export interface Came {
  /** Whether the disk its machine reports may still be the one from before. */
  readonly isJust: boolean;
  readonly last: Pick<NonNullable<Storage["last"]>, "back">;
  /** Bytes in use before it, where this page asked for it. */
  readonly was: number | null;
}

const WHOLE = 100;

/**
 * The parts of `machine`'s disk, each within it. Right after a clear a machine still reports how full
 * the disk was before, so what came back is taken off that.
 */
export const filledOf = (
  { vitals }: Pick<Machine, "vitals">,
  back: number,
  cleared: Came | null
) => {
  const disk = vitals?.disk;

  if (disk === undefined || disk.total <= 0) {
    return null;
  }

  const size = disk.total;
  const percentOf = (part: number) => Math.round((part / size) * WHOLE);
  const last = cleared?.last.back ?? 0;
  const was = cleared?.was ?? null;
  const isBehind = cleared?.isJust === true && disk.used === was;
  const used = Math.min(size, Math.max(0, disk.used - (isBehind ? last : 0)));

  const came = Math.min(last, size - used);
  const goes = Math.min(back, used);

  return {
    came,
    goes,
    free: size - used - came,
    percent: percentOf(used),
    stays: used - goes,
    wasPercent: was === null ? null : percentOf(was),
  } satisfies Filled;
};

/** The headline of what is ticked, on one machine or on all. */
export const canComeBack = (back: number, isSized: boolean) =>
  `${isSized ? upper(roomText(back)) : "Space"} can come back`;

export const NOTHING_TO_CLEAR = "Nothing to clear";

/** Why there is nothing to clear on `where`, which names one machine or some. */
export const nothingOn = (where: string) =>
  `What is on ${where} is in use, or only you can say.`;

/** All that goes from a machine as a line of its own, or that nothing does. */
export const rowWords = (groups: readonly Group[]) =>
  groups.length === 0 ? NOTHING_TO_CLEAR : upper(goesWords(groups));
