import type { FocusEventHandler } from "react";

/** What makes a button one of the stops of a list that is one stop for Tab. */
export interface Stop {
  readonly "data-stop": string;
  readonly onFocus: FocusEventHandler<HTMLElement>;
  readonly tabIndex: 0 | -1;
}

/** Where a button of a list is drawn. */
export type Box = Pick<DOMRect, "bottom" | "left" | "top">;

const nearest = (
  boxes: readonly Box[],
  { left }: Box,
  isOn: (box: Box) => boolean
) => {
  let best = -1;
  let far = Infinity;

  for (const [index, box] of boxes.entries()) {
    const away = Math.abs(box.left - left);

    if (isOn(box) && away < far) {
      best = index;
      far = away;
    }
  }

  return best;
};

const middle = ({ bottom, top }: Box) => (bottom + top) / 2;

const below = (boxes: readonly Box[], from: Box) => {
  const under = boxes.filter((box) => box.top >= middle(from));
  const line = Math.min(...under.map(({ bottom }) => bottom));

  return nearest(
    boxes,
    from,
    (box) => box.top >= middle(from) && middle(box) <= line
  );
};

const above = (boxes: readonly Box[], from: Box) => {
  const over = boxes.filter((box) => box.bottom <= middle(from));
  const line = Math.max(...over.map(({ top }) => top));

  return nearest(
    boxes,
    from,
    (box) => box.bottom <= middle(from) && middle(box) >= line
  );
};

/**
 * Which button of a list a key moves to from the one at `index`, by where each is drawn, or null for a
 * key that moves nowhere. Up and down keep to a column, whatever the width of the page makes of it.
 */
export const stopAfter = (
  key: string,
  boxes: readonly Box[],
  index: number
) => {
  const from = boxes[index];

  if (from === undefined) {
    return null;
  }

  const to = new Map([
    ["ArrowDown", () => below(boxes, from)],
    ["ArrowLeft", () => index - 1],
    ["ArrowRight", () => index + 1],
    ["ArrowUp", () => above(boxes, from)],
    ["End", () => boxes.length - 1],
    ["Home", () => 0],
  ]).get(key)?.();

  if (to === undefined) {
    return null;
  }

  return boxes[to] === undefined ? index : to;
};
