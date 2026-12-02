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

/**
 * Where to put a popover so it stays inside the viewport: above its anchor, centred on it, or
 * below when there is no room above, and moved in from an edge it would cross.
 */
export const placeOf = (anchor: Anchor, popover: Size, viewport: Size) => {
  const left = clamp(
    anchor.x - popover.width / 2,
    MARGIN,
    Math.max(MARGIN, viewport.width - MARGIN - popover.width)
  );

  const above = anchor.top - GAP - popover.height;
  const below = anchor.bottom + GAP;
  const roomBelow = viewport.height - MARGIN - (below + popover.height);

  if (above >= MARGIN || roomBelow < 0) {
    return { left, top: Math.max(MARGIN, above) };
  }

  return { left, top: below };
};
