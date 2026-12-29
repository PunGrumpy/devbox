import type { Point } from "@/lib/topology-router";

const CORNER = 8;
const HEAD_LONG = 6;
const HEAD_WIDE = 4.5;
const LEAVES = 1;

const SHORT = 3;

const lengthOf = ([ax, ay]: Point, [bx, by]: Point) =>
  Math.hypot(bx - ax, by - ay);

const along = (from: Point, to: Point, by: number) => {
  const share = by / (lengthOf(from, to) || 1);

  return [
    from[0] + (to[0] - from[0]) * share,
    from[1] + (to[1] - from[1]) * share,
  ] satisfies Point;
};

const written = ([x, y]: Point) =>
  `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`;

const cornerAt = (
  before: Point,
  corner: Point,
  { isLast, next }: { isLast: boolean; next: Point }
) => {
  const left = lengthOf(corner, next);

  const by = Math.min(
    CORNER,
    lengthOf(before, corner) / 2,
    isLast ? Math.max(1, left - HEAD_LONG) : left / 2
  );

  return `L${written(along(corner, before, by))}Q${written(corner)} ${written(along(corner, next, by))}`;
};

const headAt = (before: Point, tip: Point) => {
  const [x, y] = along(tip, before, HEAD_LONG);

  const [across, down] = [
    Math.sign(tip[1] - before[1]),
    Math.sign(tip[0] - before[0]),
  ];

  const sides = [-HEAD_WIDE, HEAD_WIDE].map((by) =>
    written([x + across * by, y + down * by])
  );

  return `M${sides[0]}L${written(tip)}L${sides[1]}`;
};

/**
 * How a line through `points` is drawn: its corners are round, and its open head stops short of
 * what it points at. Null for a line that leads nowhere.
 */
export const drawnLine = (points: readonly Point[]) => {
  const [first, second] = points;
  const [before, last] = points.slice(-2);

  if (
    first === undefined ||
    second === undefined ||
    before === undefined ||
    last === undefined
  ) {
    return null;
  }

  const tip = along(last, before, SHORT);
  const way = [along(first, second, LEAVES), ...points.slice(1, -1), tip];

  const corners = way.slice(1, -1).map((corner, at) =>
    cornerAt(way[at] ?? corner, corner, {
      isLast: at === way.length - 3,
      next: way[at + 2] ?? corner,
    })
  );

  return {
    head: headAt(before, tip),
    line: `M${written(way[0] ?? first)}${corners.join("")}L${written(tip)}`,
  };
};
