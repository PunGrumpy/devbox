import { countText, listed } from "@/lib/count";
import { roomText } from "@/lib/disk-size";
import type { MachineDisk } from "@/lib/disks";
import type { Machine, Storage } from "@/lib/machines";

/** `text` as a sentence begins. */
export const upper = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** `text` in the middle of a sentence. */
export const lowered = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

/** `count` of what `one` names, such as `1 worktree` or `1,204 worktrees`. */
export const some = (count: number, one: string, many = `${one}s`) =>
  `${countText(count)} ${count === 1 ? one : many}`;

/** What a kind that can go is called where it stands alone: a cache by its owner. */
export const goesName = (kind: string) => (kind === "go" ? "Go builds" : kind);

/** What went of one kind, in running words: `62 worktrees`, or a cache by its owner. */
export const wentName = (kind: string, count: number) =>
  kind === WORKTREES ? some(count, "worktree") : goesName(kind);

/** One kind that can go, as a machine sums it up. */
export type Goes = Storage["goes"][number];

export const WORKTREES = "worktrees";

/** The caches this page can offer to clear, in the order a machine takes them. */
export const CACHES = ["bun", "pnpm", "npm", "uv", "pip", "go"] as const;

const isOneOf = (kinds: readonly string[], kind: string) =>
  kinds.includes(kind);

/** Whether the page can offer to clear one kind of what a machine lists. */
export const isOffered = ({ count, kind }: Goes) =>
  count > 0 && (kind === WORKTREES || isOneOf(CACHES, kind));

/** What the page offers to clear, as one box to tick. */
export interface Group {
  readonly goes: readonly Goes[];
  readonly id: "caches" | "worktrees";
}

/** What a machine can clear, in the groups the page shows. A kind the page does not know is in none. */
export const groupsOf = (goes: readonly Goes[]) => {
  const offered = goes.filter(isOffered);
  const trees = offered.filter(({ kind }) => kind === WORKTREES);

  const caches = CACHES.flatMap((kind) =>
    offered.filter((each) => each.kind === kind)
  );

  return [
    { goes: trees, id: "worktrees" } satisfies Group,
    { goes: caches, id: "caches" } satisfies Group,
  ].filter((group) => group.goes.length > 0);
};

/** What a machine says can go and this page cannot offer, which stays until the hub knows it. */
export const unknownIn = ({ goes }: Pick<Storage, "goes">) =>
  goes.filter((each) => each.count > 0 && !isOffered(each));

const USER_OP = "workspace";

/**
 * Why a machine has no list on the page. An `untrusted` one does not trust the hub's key, and the
 * devboxd of a `not-allowed` one does not let the hub ask for what its user can do.
 */
export type Without = "away" | "mac" | "not-allowed" | "old" | "untrusted";

/** Why the page has no list of `machine` to act on, or null when it has one. */
export const withoutOf = (machine: Machine) => {
  if (machine.state === "offline") {
    return "away" satisfies Without;
  }

  if (machine.spoke === "untrusted") {
    return "untrusted" satisfies Without;
  }

  if (machine.host?.ops?.includes(USER_OP) === false) {
    return "not-allowed" satisfies Without;
  }

  if (machine.storage !== undefined) {
    return null;
  }

  return (machine.kind === "mac" ? "mac" : "old") satisfies Without;
};

/** How long the page shows what the last clear came to, before a newer list takes its place. */
export const SHOWN_MS = 600_000;

/** Whether the last clear of a machine is still what the page has to say of it, by what it reports alone. */
export const isLately = ({ at, last }: Storage, now: number) => {
  const ended = last === null ? Number.NaN : Date.parse(last.at);

  return (
    last !== null &&
    (at === null || Date.parse(at) <= ended || now - ended < SHOWN_MS)
  );
};

/** What comes back when everything the page can offer goes. */
export const allBack = ({ back, goes }: Pick<Storage, "back" | "goes">) => {
  let left = back;

  for (const each of unknownIn({ goes })) {
    left -= each.back ?? 0;
  }

  return Math.max(0, left);
};

const treesOf = ({ goes }: Group) => {
  let count = 0;

  for (const each of goes) {
    count += each.count;
  }

  return count;
};

/** What a group is called when all of it goes: `63 finished worktrees`, or the caches. */
export const wholeName = (group: Group) =>
  group.id === "caches"
    ? "Package caches"
    : some(treesOf(group), "finished worktree");

/** All that goes from a machine in running words, such as `63 finished worktrees and package caches`. */
export const goesWords = (groups: readonly Group[]) =>
  listed(groups.map((group) => lowered(wholeName(group))));

const LEAST_BACK = 1e9;
const WARNS_AT = 0.8;

/**
 * That a hub can clear space on a disk that fills. `offer` says how much and of what, and is null
 * while the machine clears and right after, when the act itself says how that goes.
 */
export interface Room {
  readonly offer: string | null;
}

const isJust = (last: Storage["last"], now: number) =>
  last !== null && now - Date.parse(last.at) < SHOWN_MS;

const endsWarning = (back: number, { total, used }: MachineDisk) =>
  used >= total * WARNS_AT && used - back < total * WARNS_AT;

/**
 * What can come back on `disk` of `machine`, where that is enough to say so there: 1 GB, or less when
 * it ends the warning. Null for a disk that does not hold the home directory, which is where all that
 * devbox clears lies.
 */
export const roomOn = (machine: Machine, disk: MachineDisk, now: number) => {
  const { storage, vitals } = machine;

  if (
    storage === undefined ||
    withoutOf(machine) !== null ||
    vitals?.disk.total !== disk.total
  ) {
    return null;
  }

  if (storage.state === "clearing" || isJust(storage.last, now)) {
    return { offer: null } satisfies Room;
  }

  const groups = groupsOf(storage.goes);
  const back = allBack(storage);

  return groups.length > 0 && (back >= LEAST_BACK || endsWarning(back, disk))
    ? ({
        offer: `${roomText(back)} can come back: ${goesWords(groups)}.`,
      } satisfies Room)
    : null;
};

/** That the code a press on Clear space needs did not come. */
export const NOT_LOADED = "What clears space did not load. Try again.";
