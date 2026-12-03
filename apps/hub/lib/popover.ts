/**
 * How a chart lays its samples across its width: `bars` gives each sample an equal slot, and
 * `points` puts the first sample on the left edge and the last on the right one.
 */
export type Layout = "bars" | "points";

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

/** The sample under a point that lies `fraction` of the way across a chart of `count` samples. */
export const sampleAt = (fraction: number, count: number, layout: Layout) => {
  const last = count - 1;

  return clamp(
    layout === "bars"
      ? Math.floor(fraction * count)
      : Math.round(fraction * last),
    0,
    last
  );
};

/** How far across a chart of `count` samples the middle of one sample lies, from 0 to 1. */
export const centerOf = (sample: number, count: number, layout: Layout) => {
  if (layout === "bars") {
    return (sample + 1 / 2) / count;
  }

  return count > 1 ? sample / (count - 1) : 1 / 2;
};

/** Where a popover points: a spot across the top and bottom of what it describes. */
export interface Anchor {
  bottom: number;
  top: number;
  x: number;
}

interface Size {
  height: number;
  width: number;
}

const GAP = 8;
const MARGIN = 8;

/** Which side of its anchor a popover goes to when there is room on both. */
export type Side = "above" | "below";

/**
 * Where to put a popover so it stays inside the viewport: on the `side` of its anchor it prefers,
 * centred on it, or on the other side when there is no room, and moved in from an edge it would
 * cross.
 */
export const placeOf = (
  anchor: Anchor,
  popover: Size,
  viewport: Size,
  side: Side = "above"
) => {
  const left = clamp(
    anchor.x - popover.width / 2,
    MARGIN,
    Math.max(MARGIN, viewport.width - MARGIN - popover.width)
  );

  const above = anchor.top - GAP - popover.height;
  const below = anchor.bottom + GAP;
  const fitsAbove = above >= MARGIN;
  const fitsBelow = below + popover.height <= viewport.height - MARGIN;

  if (side === "below" ? fitsBelow : !fitsAbove && fitsBelow) {
    return { left, top: below };
  }

  return { left, top: Math.max(MARGIN, above) };
};

/**
 * Which sample a popover shows, or null when it is shut. `quiet` holds it shut after Escape until
 * the pointer leaves, so a pointer that has not moved away does not open it again.
 */
export interface Peek {
  readonly quiet: boolean;
  readonly shown: number | null;
}

export const SHUT: Peek = { quiet: false, shown: null };

const NEXT = {
  escape: () => ({ quiet: true, shown: null }),
  focus: (peek, sample) => ({ ...peek, shown: peek.shown ?? sample }),
  leave: () => SHUT,
  pick: (_, sample) => ({ quiet: false, shown: sample }),
  point: (peek, sample) =>
    peek.quiet ? peek : { quiet: false, shown: sample },
  shut: (peek) => ({ ...peek, shown: null }),
  slide: (peek, sample) =>
    peek.shown === null ? peek : { ...peek, shown: sample },
  tap: (peek, sample) => ({
    quiet: false,
    shown: peek.shown === sample ? null : sample,
  }),
} satisfies Record<string, (peek: Peek, sample: number | null) => Peek>;

/**
 * What happens to a popover: a mouse or pen over a sample, or off the chart with no sample, a
 * finger that taps or slides, a sample picked with the keyboard, focus arriving, the pointer
 * leaving, Escape, and anything else that shuts it: focus leaving, a press elsewhere, or its chart
 * moving on the page.
 */
export type PeekEvent = keyof typeof NEXT;

/** The popover after `event` at `sample`. */
export const nextPeek = (
  peek: Peek,
  event: PeekEvent,
  sample: number | null = null
) => NEXT[event](peek, sample);

/** How long the pointer rests on cut text before its tooltip opens, in milliseconds. */
export const TIP_DELAY_MS = 400;

/**
 * How long after one tooltip shuts the next opens at once, so a pointer sweeping down a column
 * of cut names reads each without waiting again.
 */
export const TIP_WARM_MS = 300;

/** How long a finger holds on cut text in a link before its tooltip opens instead of the link. */
export const TIP_HOLD_MS = 450;

/** How long to wait before a tooltip opens at `now`, when the last one shut at `shutAt`. */
export const tipDelay = (now: number, shutAt: number | null) =>
  shutAt !== null && now - shutAt < TIP_WARM_MS ? 0 : TIP_DELAY_MS;

/** Whether a box that shows `shown` pixels of text `full` pixels wide cuts it off. */
export const isCut = (full: number, shown: number) => full > shown;
