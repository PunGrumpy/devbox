import { listed } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { span } from "@/lib/machines";
import { roomText, WORKTREES } from "@/lib/storage";
import { hasGoes, isLost, restLeft } from "@/lib/storage-view";
import type { Seen } from "@/lib/storage-view";
import { FIRST_LOOK, some } from "@/lib/storage-words";

const MOST_NAMED = 2;
const MOST_LETTERS = 32;

/** What the one button beside the headline does, or that there is none. */
export type Act =
  | {
      readonly kind: "clear";
      readonly label: string;
      /** The machines the press clears, which may be none. */
      readonly machines: readonly Machine[];
    }
  | { readonly kind: "clearing" }
  | { readonly kind: "look"; readonly label: string }
  | { readonly kind: "looking" }
  | { readonly kind: "none" };

/** The one sentence at the top of Storage, what it is about, and what to press. */
export interface Hero {
  readonly act: Act;
  readonly big: string;
  /** Whether the words end in a way to have the machines look again. */
  readonly canLook: boolean;
  readonly sub: string;
}

const namesOf = (seens: readonly Seen[]) => {
  const named = listed(seens.map(({ machine }) => machine.name));

  return seens.length > MOST_NAMED ||
    (seens.length > 1 && named.length > MOST_LETTERS)
    ? some(seens.length, "machine")
    : named;
};

const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const isGoing = ({ view }: Seen) =>
  view.kind === "clearing" || (view.kind === "ended" && !isLost(view));

const goingHero = (going: readonly Seen[]) => {
  let back = 0;
  let isSized = true;

  for (const { back: each, view } of going) {
    back += each;
    isSized &&= "asked" in view && view.asked !== null && each > 0;
  }

  return {
    act: { kind: "clearing" },
    big: isSized ? `Clearing ${roomText(back)}` : "Clearing",
    canLook: false,
    sub: `On ${namesOf(going)}. It goes on when you leave this page.`,
  } satisfies Hero;
};

/** How much came back with a clear, or that nothing went, or that nobody could size what did. */
export const cameWords = (back: number, wentCount: number) => {
  if (back > 0) {
    return `${upper(roomText(back))} came back`;
  }

  return wentCount > 0 ? "Space came back" : "Nothing went";
};

type Last = Extract<Seen["view"], { kind: "cleared" }>["last"];

/** What stayed of what was to go, such as `1 worktree stayed.`, or null when all went. */
export const stayedWords = (lasts: readonly Last[]) => {
  let count = 0;
  let named = 0;

  for (const { stayed, stayedCount } of lasts) {
    count += stayedCount;
    named += stayed.filter(({ kind }) => kind === WORKTREES).length;
  }

  if (count === 0) {
    return null;
  }

  return `${named === count ? some(count, "worktree") : count} stayed.`;
};

/** How full a disk is after a clear, and was before it where the page knows. */
export const fullWords = ({ filled, machine: { name } }: Seen) => {
  if (filled === null) {
    return null;
  }

  const { percent, wasPercent } = filled;

  return wasPercent === null || wasPercent === percent
    ? `${name} is ${percent}% full.`
    : `${name} is ${percent}% full, and was ${wasPercent}%.`;
};

const lastsOf = (cleared: readonly Seen[]) =>
  cleared.flatMap(({ view }) => (view.kind === "cleared" ? [view.last] : []));

const clearedHero = (cleared: readonly Seen[], left: readonly Seen[]) => {
  const lasts = lastsOf(cleared);
  let came = 0;
  let went = 0;
  let more = 0;

  for (const { back, went: kinds } of lasts) {
    came += back;

    for (const { count } of kinds) {
      went += count;
    }
  }

  for (const { back } of left) {
    more += back;
  }

  const full =
    cleared.length > MOST_NAMED
      ? [`On ${namesOf(cleared)}.`]
      : cleared.flatMap((each) => fullWords(each) ?? []);

  return {
    act:
      more > 0
        ? {
            kind: "clear",
            label: `Clear ${roomText(more)} on ${namesOf(left)}`,
            machines: left.map(({ machine }) => machine),
          }
        : { kind: "look", label: "Look again" },
    big: cameWords(came, went),
    canLook: more > 0,
    sub: [...full, stayedWords(lasts)]
      .filter((each) => each !== null)
      .join(" "),
  } satisfies Hero;
};

const nothingOn = (seens: readonly Seen[]) => {
  const [only] = seens;

  if (only !== undefined && seens.length === 1) {
    return only.machine.name;
  }

  return seens.length === 2 ? "both machines" : "the machines";
};

const emptyHero = (seens: readonly Seen[]) => {
  const lost = seens.filter(({ view }) => isLost(view));
  const ready = seens.filter(({ view }) => view.kind === "ready");

  if (
    seens.some(
      ({ view }) =>
        view.kind === "looking" || (view.kind === "ready" && view.isLooking)
    )
  ) {
    return {
      act: { kind: "looking" },
      big: "Looking",
      canLook: false,
      sub: FIRST_LOOK,
    } satisfies Hero;
  }

  if (lost.length > 0) {
    return {
      act: { kind: "look", label: "Look again" },
      big: "What went is not known",
      canLook: false,
      sub: `${namesOf(lost)} ${lost.length === 1 ? "has" : "have"} not said. Look again, or read the log.`,
    } satisfies Hero;
  }

  if (ready.length > 0) {
    return {
      act: { kind: "look", label: "Look again" },
      big: "Nothing to clear",
      canLook: false,
      sub: `What is on ${nothingOn(ready)} is in use, or only you can say.`,
    } satisfies Hero;
  }

  return seens.some(({ view }) => view.kind === "unlooked")
    ? ({
        act: { kind: "look", label: "Look" },
        big: "Not looked yet",
        canLook: false,
        sub: FIRST_LOOK,
      } satisfies Hero)
    : ({
        act: { kind: "none" },
        big: "Nothing to clear now",
        canLook: false,
        sub: "No machine here can say what may go. Each says why below.",
      } satisfies Hero);
};

const readyBig = (back: number, isSized: boolean, isAnyOn: boolean) => {
  if (!isAnyOn) {
    return "0 GB can come back";
  }

  return isSized
    ? `${upper(roomText(back))} can come back`
    : "Space can come back";
};

const readyHero = (offering: readonly Seen[]) => {
  const from = offering.filter(
    ({ back, hasUnsized }) => back > 0 || hasUnsized
  );

  const can = offering.filter(({ canClear }) => canClear);
  const ticked = from.length > 0 ? from : can;
  let back = 0;

  for (const { back: each } of ticked) {
    back += each;
  }

  const isAnyOn = ticked.length > 0;
  const isSized = back > 0 || !ticked.some(({ hasUnsized }) => hasUnsized);
  const isWaiting = isAnyOn && can.length === 0;

  const isLeast = ticked.some(
    ({ hasUnsized, machine }) => hasUnsized || machine.storage?.partial === true
  );

  const names = namesOf(ticked);

  const where = isLeast
    ? `At least that much, from ${names}.`
    : `From ${names}.`;

  const words = isSized
    ? `${where} What is in use stays.`
    : `Its owner cannot say how much. From ${names}. What is in use stays.`;

  return {
    act: isWaiting
      ? { kind: "looking" }
      : {
          kind: "clear",
          label: isAnyOn && isSized ? `Clear ${roomText(back)}` : "Clear",
          machines: can.map(({ machine }) => machine),
        },
    big: readyBig(back, isSized, isAnyOn),
    canLook: true,
    sub: isAnyOn ? words : "Nothing is ticked.",
  } satisfies Hero;
};

/**
 * What Storage says first, for all its machines: what goes on now, else what came back, else what can.
 * The number is the sum of what each machine said, less what is not ticked.
 */
export const heroOf = (seens: readonly Seen[]) => {
  const going = seens.filter(isGoing);

  if (going.length > 0) {
    return goingHero(going);
  }

  const cleared = seens.filter(({ view }) => view.kind === "cleared");
  const left = seens.filter(({ back, canClear }) => canClear && back > 0);

  if (cleared.length > 0 && cleared.length >= left.length) {
    return clearedHero(cleared, left);
  }

  const offering = seens.filter(hasGoes);

  return offering.length === 0 ? emptyHero(seens) : readyHero(offering);
};

const LOOKS_AGAIN: ReadonlySet<Seen["view"]["kind"]> = new Set([
  "cleared",
  "ready",
  "unknown",
  "unlooked",
]);

const looksAgain = ({ view }: Seen) =>
  LOOKS_AGAIN.has(view.kind) || isLost(view);

/** The machines a press on Look again asks. */
export const canLookAgain = (seens: readonly Seen[]) =>
  seens.flatMap((seen) => (looksAgain(seen) ? [seen.machine] : []));

/** What stands in place of Look again. `said` is it without the time, which would be read out as it runs down. */
export interface Looks {
  readonly isResting: boolean;
  readonly said: string;
  readonly text: string;
}

/**
 * That the machines look, or when they can again, where every one that could look has looked too short
 * a time ago. Null where a press would have one look.
 */
export const lookState = (seens: readonly Seen[], now: number) => {
  const could = seens.filter(looksAgain);

  if (
    could.some(
      ({ standing, view }) =>
        (view.kind === "ready" && view.isLooking) ||
        standing.look?.phase === "asking"
    )
  ) {
    return {
      isResting: false,
      said: "Looking",
      text: "Looking",
    } satisfies Looks;
  }

  const rests = could.map(({ standing }) => restLeft(standing.look, now));
  const waits = rests.filter((left) => left !== null);
  const said = "Looked just now";

  return waits.length > 0 && waits.length === rests.length
    ? ({
        said,
        isResting: true,
        text: `${said}, and can look again in ${span(Math.min(...waits))}`,
      } satisfies Looks)
    : null;
};
