import type { Machine, Storage } from "@/lib/machines";
import {
  backOf,
  groupsOf,
  isAnyTicked,
  isAnyUnsized,
  withoutOf,
} from "@/lib/storage";
import type { Without } from "@/lib/storage";
import { hasTold, NEW, onList, wholeOf } from "@/lib/storage-store";
import type { Asked, Clearing, Look, Standing } from "@/lib/storage-store";

const SHOWN_MS = 600_000;
const LOOKING_MS = 360_000;
const REST_MS = 600_000;
const LATE_MS = 180_000;
const REPORT_MS = 90_000;
const WHOLE = 100;

type Last = NonNullable<Storage["last"]>;

type Going = Extract<Clearing, { phase: "going" }>;

/** How a machine stands on Storage, which decides what its card shows. */
export type View =
  | {
      readonly kind: "without";
      /** Whether it went away in the middle of a clear, so that what went is not known yet. */
      readonly isClearing: boolean;
      readonly why: Without;
    }
  | { readonly kind: "looking" }
  | { readonly kind: "unlooked" }
  | { readonly kind: "unknown"; readonly state: string }
  | {
      readonly asked: Asked | null;
      readonly going: Going | null;
      readonly kind: "clearing";
    }
  | {
      readonly asked: Asked | null;
      /** Whether it is so long ago that a machine that says nothing will not. */
      readonly isLate: boolean;
      readonly kind: "ended";
      readonly ok: boolean;
      readonly run: string;
      /** The kinds its log said it was done with. */
      readonly went: readonly string[];
    }
  | {
      /** Whether the disk its machine reports may still be the one from before. */
      readonly isJust: boolean;
      readonly kind: "cleared";
      readonly last: Last;
      readonly ok: boolean;
      /** Bytes in use before it, where this page asked for it. */
      readonly was: number | null;
    }
  | { readonly isLooking: boolean; readonly kind: "ready" };

const STATES: ReadonlySet<string> = new Set(["clearing", "looking", "ready"]);

const hasAsked = (at: string | null, look: Look | null, now: number) =>
  look?.phase === "looking" &&
  look.before === at &&
  now - look.since < LOOKING_MS;

const isLooking = (
  { at, state }: Pick<Storage, "at" | "state">,
  look: Look | null,
  now: number
) => state === "looking" || look?.phase === "asking" || hasAsked(at, look, now);

const isShown = (
  { at, last }: Storage,
  { clearing, seen }: Standing,
  now: number
) => {
  if (last === null || last.run === seen) {
    return false;
  }

  const isOwn =
    clearing?.phase === "ended" &&
    clearing.run === last.run &&
    now - clearing.at < SHOWN_MS;

  const ended = Date.parse(last.at);

  return (
    isOwn || at === null || Date.parse(at) <= ended || now - ended < SHOWN_MS
  );
};

const clearedOf = (last: Last, clearing: Clearing | null, now: number) => {
  const own =
    clearing?.phase === "ended" && clearing.run === last.run ? clearing : null;

  return {
    last,
    isJust: own !== null && now - own.at < REPORT_MS,
    kind: "cleared",
    ok: own?.ok ?? true,
    was: own?.asked?.used ?? null,
  } satisfies View;
};

const viewWith = (storage: Storage, standing: Standing, now: number) => {
  const { clearing, look } = standing;

  if (clearing?.phase === "asking" || clearing?.phase === "going") {
    return {
      asked: clearing.asked,
      going: clearing.phase === "going" ? clearing : null,
      kind: "clearing",
    } satisfies View;
  }

  if (clearing?.phase === "ended" && !hasTold(storage.last, clearing.run)) {
    return {
      asked: clearing.asked,
      isLate: now - clearing.at > LATE_MS,
      kind: "ended",
      ok: clearing.ok,
      run: clearing.run,
      went: clearing.went,
    } satisfies View;
  }

  if (storage.state === "clearing") {
    return { asked: null, going: null, kind: "clearing" } satisfies View;
  }

  if (!STATES.has(storage.state)) {
    return { kind: "unknown", state: storage.state } satisfies View;
  }

  if (storage.last !== null && isShown(storage, standing, now)) {
    return clearedOf(storage.last, clearing, now);
  }

  const looks = isLooking(storage, look, now);

  if (storage.list === null) {
    return { kind: looks ? "looking" : "unlooked" } satisfies View;
  }

  return { isLooking: looks, kind: "ready" } satisfies View;
};

/** How `machine` stands, by what it reports and what this page asked of it. */
export const viewOf = (machine: Machine, standing: Standing, now: number) => {
  const why = withoutOf(machine);

  if (why !== null || machine.storage === undefined) {
    const phase = standing.clearing?.phase;

    return {
      isClearing: phase === "going" || phase === "asking",
      kind: "without",
      why: why ?? "old",
    } satisfies View;
  }

  return viewWith(machine.storage, standing, now);
};

/** The machine's own standing, on the list it reports now. */
export const standingOf = (
  standings: ReadonlyMap<string, Standing>,
  { name, storage }: Machine
) => onList(standings.get(name) ?? NEW, storage?.list ?? null);

/** Milliseconds until a machine that rests looks again when asked, or null when it does now. */
export const restLeft = (look: Look | null, now: number) => {
  if (look?.phase !== "rested") {
    return null;
  }

  const left = Date.parse(look.looked) + REST_MS - now;

  return left > 0 ? left : null;
};

interface Disk {
  readonly size: number;
  readonly used: number;
}

const percentOf = (part: number, { size }: Disk) =>
  size > 0 ? Math.round((part / size) * WHOLE) : 0;

/** How a machine's disk is filled: what stays, what goes, what came back with the last clear, and what is free. */
export interface Filled {
  readonly came: number;
  readonly free: number;
  readonly goes: number;
  readonly percent: number;
  readonly stays: number;
  readonly wasPercent: number | null;
}

/**
 * The parts of `machine`'s disk, each within it. Right after a clear a machine still reports how full
 * the disk was before, so what came back is taken off that.
 */
export const filledOf = (machine: Machine, view: View, back: number) => {
  const disk = machine.vitals?.disk;

  if (disk === undefined || disk.total <= 0) {
    return null;
  }

  const size = disk.total;
  const cleared = view.kind === "cleared" ? view : null;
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
    percent: percentOf(used, { size, used }),
    stays: used - goes,
    wasPercent: was === null ? null : percentOf(was, { size, used }),
  } satisfies Filled;
};

/** A machine as the page draws it. */
export interface Seen {
  /** Bytes that come back of what is ticked, or of what it clears now. */
  readonly back: number;
  /** Whether a press on Clear has something to send. */
  readonly canClear: boolean;
  readonly filled: Filled | null;
  /** Whether what is ticked holds something nobody can size. */
  readonly hasUnsized: boolean;
  readonly machine: Machine;
  readonly standing: Standing;
  readonly view: View;
}

/** All the page needs of one machine, worked out once. */
export const seenOf = (
  machine: Machine,
  standings: ReadonlyMap<string, Standing>,
  now: number
) => {
  const standing = standingOf(standings, machine);
  const view = viewOf(machine, standing, now);
  const { storage } = machine;
  const { book, choices } = standing;
  const isReady = view.kind === "ready" && storage !== undefined;

  const asked =
    view.kind === "clearing" || view.kind === "ended"
      ? (view.asked?.back ?? 0)
      : 0;

  const back = isReady ? backOf(storage, choices, wholeOf(book)) : asked;

  return {
    back,
    machine,
    standing,
    view,
    canClear: isReady && !view.isLooking && isAnyTicked(storage.goes, choices),
    filled: filledOf(machine, view, back),
    hasUnsized: isReady && isAnyUnsized(storage.goes, choices),
  } satisfies Seen;
};

/** Whether a machine offers anything to tick. */
export const hasGoes = ({ machine: { storage }, view }: Seen) =>
  view.kind === "ready" &&
  storage !== undefined &&
  groupsOf(storage.goes).length > 0;

/** Whether a clear ended in a way that leaves nobody sure what went: it stopped, or its machine never said. */
export const isLost = (view: View) =>
  view.kind === "ended" && (view.isLate || !view.ok);

/** Whether a machine is at something the page waits for: a look, a clear, or what it says of one. */
export const isBusy = ({ view }: Seen) => {
  if (view.kind === "ended") {
    return !isLost(view);
  }

  return view.kind === "ready"
    ? view.isLooking
    : view.kind === "clearing" || view.kind === "looking";
};
