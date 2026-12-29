/** Where something stands on the page. */
export type Spot = Pick<DOMRect, "height" | "left" | "top" | "width">;

const WAYS = new Map<string, readonly [right: number, down: number]>([
  ["ArrowDown", [0, 1]],
  ["ArrowLeft", [-1, 0]],
  ["ArrowRight", [1, 0]],
  ["ArrowUp", [0, -1]],
]);

const LEAST = 4;

const WIDE = 2.5;
const ASIDE = 2;

const middleOf = ({ height, left, top, width }: Spot) =>
  [left + width / 2, top + height / 2] as const;

/**
 * Which of `spots` an arrow key moves to from `from`: the nearest that way, or null for another key
 * and where nothing stands that way.
 */
export const nearestTo = (key: string, from: Spot, spots: readonly Spot[]) => {
  const [right, down] = WAYS.get(key) ?? [0, 0];
  const [x, y] = middleOf(from);

  const [best] = spots
    .flatMap((spot, at) => {
      const [left, top] = middleOf(spot);
      const ahead = (left - x) * right + (top - y) * down;
      const aside = Math.abs((left - x) * down) + Math.abs((top - y) * right);

      return ahead < LEAST || aside > ahead * WIDE
        ? []
        : [{ at, far: ahead + aside * ASIDE }];
    })
    .toSorted((a, b) => a.far - b.far);

  return best?.at ?? null;
};
