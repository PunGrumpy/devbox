import { ICON, STATE_ROOM, TAB } from "@/lib/topology-boxes";
import type { Box, Rect, Tile } from "@/lib/topology-boxes";
import type { Plan } from "@/lib/topology-plan";
import type { Point, Route } from "@/lib/topology-router";
import type { Measure } from "@/lib/topology-text";

const NEAR = 6;

interface Segment {
  readonly from: Point;
  readonly to: Point;
}

const segmentsOf = ({ points }: Pick<Route, "points">) =>
  points.flatMap((to, at) => {
    const from = points[at - 1];

    return from === undefined ? [] : [{ from, to } satisfies Segment];
  });

const spanOf = ({ from, to }: Segment) =>
  ({
    height: Math.abs(from[1] - to[1]),
    width: Math.abs(from[0] - to[0]),
    x: Math.min(from[0], to[0]),
    y: Math.min(from[1], to[1]),
  }) satisfies Rect;

const isOver = (a: Rect, b: Rect) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

const isWithin = (inner: Rect, outer: Rect) =>
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1;

const iconOf = ({ centre, top }: Tile) =>
  ({
    height: ICON,
    width: ICON,
    x: centre - ICON / 2,
    y: top,
  }) satisfies Rect;

const NAME_TALL = 18;
const CAPTION_TALL = 16;
const UNDER_ICON = 8;

const wordsOf = ({ centre, height, lines, room, top, width }: Tile) =>
  ({
    width,
    height: Math.max(
      height - ICON,
      UNDER_ICON + lines.length * NAME_TALL + room * CAPTION_TALL
    ),
    x: centre - width / 2,
    y: top + ICON,
  }) satisfies Rect;

const saidIn = (
  { about, height, kind, name, note, width, x, y }: Box,
  measure: Measure
) => {
  const face = kind === "zone" ? "zone" : "title";
  const aside = about === null ? 0 : 8 + measure(about, "cap");

  return [
    {
      height: Math.min(TAB[kind], height),
      width: TAB[kind] + 10 + measure(name, face) + aside,
      x,
      y,
    },
    ...(kind === "block"
      ? [
          {
            height: 18,
            width: STATE_ROOM,
            x: x + width - STATE_ROOM - 12,
            y: y + 9,
          },
        ]
      : []),
    ...(note === null ? [] : [note]),
  ] satisfies Rect[];
};

const sharedOf = (one: readonly Point[], other: readonly Point[]) => {
  let at = 0;

  while (
    at < one.length &&
    at < other.length &&
    one[at]?.[0] === other[at]?.[0] &&
    one[at]?.[1] === other[at]?.[1]
  ) {
    at += 1;
  }

  return at;
};

const wayOf = ({ from, to }: Segment) =>
  [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])] as const;

const restOf = (own: readonly Point[], other: readonly Point[]) => {
  const shared = sharedOf(own, other);

  if (shared === 0) {
    return own;
  }

  const [last, next, others] = [own[shared - 1], own[shared], other[shared]];

  if (last === undefined || next === undefined || others === undefined) {
    return own.slice(Math.max(0, shared - 1));
  }

  const [mine, theirs] = [
    wayOf({ from: last, to: next }),
    wayOf({ from: last, to: others }),
  ];

  if (mine[0] !== theirs[0] || mine[1] !== theirs[1]) {
    return own.slice(shared - 1);
  }

  const long = Math.min(
    Math.abs(next[0] - last[0]) + Math.abs(next[1] - last[1]),
    Math.abs(others[0] - last[0]) + Math.abs(others[1] - last[1])
  );

  return [
    [last[0] + mine[0] * long, last[1] + mine[1] * long] as const,
    ...own.slice(shared),
  ];
};

const apartOf = (one: Route, other: Route) => {
  let [a, b]: [readonly Point[], readonly Point[]] = [one.points, other.points];
  const isAlike = one.isMay === other.isMay;

  if (isAlike && one.from === other.from) {
    [a, b] = [restOf(a, b), restOf(b, a)];
  }

  if (isAlike && !one.isMay && one.to === other.to) {
    const [backA, backB] = [a.toReversed(), b.toReversed()];

    [a, b] = [restOf(backA, backB), restOf(backB, backA)];
  }

  return [a, b] as const;
};

const isTogether = (a: Segment, b: Segment) => {
  const [one, other] = [spanOf(a), spanOf(b)];
  const isLevel = one.height === 0 && other.height === 0;
  const isUpright = one.width === 0 && other.width === 0;

  if (isLevel) {
    return (
      Math.abs(one.y - other.y) < NEAR &&
      one.x + 0.5 < other.x + other.width &&
      other.x + 0.5 < one.x + one.width
    );
  }

  return (
    isUpright &&
    Math.abs(one.x - other.x) < NEAR &&
    one.y + 0.5 < other.y + other.height &&
    other.y + 0.5 < one.y + one.height
  );
};

const nameOf = ({ id }: Pick<Route, "id">) => `line ${id}`;

const isOnEdge = (span: Rect, { height, width, x, y }: Rect) => {
  const isOnSide =
    span.width === 0 &&
    [x, x + width].some((side) => Math.abs(side - span.x) < 2) &&
    span.y < y + height - 1 &&
    span.y + span.height > y + 1;

  const isOnTop =
    span.height === 0 &&
    [y, y + height].some((side) => Math.abs(side - span.y) < 2) &&
    span.x < x + width - 1 &&
    span.x + span.width > x + 1;

  return isOnSide || isOnTop;
};

const isOnEachOther = (route: Route, other: Route) => {
  const [mine, theirs] = apartOf(route, other);
  const beside = segmentsOf({ points: theirs });

  return segmentsOf({ points: mine }).some((one) =>
    beside.some((two) => isTogether(one, two))
  );
};

const lineFaults = (
  { layout, routes }: Pick<Plan, "layout" | "routes">,
  measure: Measure
) => {
  const tiles = [...layout.tiles.values()];

  const words = [
    ...tiles.map((tile) => ({
      rect: wordsOf(tile),
      what: `words of ${tile.id}`,
    })),
    ...layout.boxes.flatMap((box) =>
      saidIn(box, measure).map((rect) => ({ rect, what: `words of ${box.id}` }))
    ),
    ...tiles.map((tile) => ({ rect: iconOf(tile), what: `icon ${tile.id}` })),
  ];

  const lines = [...routes.values()];
  const whole = { height: layout.height, width: layout.width, x: 0, y: 0 };

  const onItsOwn = (route: Route) =>
    segmentsOf(route).flatMap((segment) => {
      const { from, to } = segment;
      const span = spanOf(segment);

      return [
        ...(from[0] === to[0] || from[1] === to[1]
          ? []
          : ["is not at right angles"]),
        ...(isWithin(span, whole) ? [] : ["runs out of the map"]),
        ...words.flatMap(({ rect, what }) =>
          isOver(span, rect) ? [`runs through the ${what}`] : []
        ),
        ...layout.boxes.flatMap((box) =>
          isOnEdge(span, box) ? [`runs on the edge of ${box.id}`] : []
        ),
      ].map((fault) => `${nameOf(route)} ${fault}`);
    });

  return lines.flatMap((route, at) => [
    ...onItsOwn(route),
    ...lines
      .slice(at + 1)
      .flatMap((other) =>
        isOnEachOther(route, other)
          ? [`${nameOf(route)} and ${nameOf(other)} lie on each other`]
          : []
      ),
  ]);
};

const boxesOf = ({ boxes, tiles }: Plan["layout"], end: string) => {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const found = new Set<string>();
  let at: string | null | undefined = tiles.get(end)?.parent ?? end;

  while (at !== null && at !== undefined) {
    found.add(at);
    at = byId.get(at)?.parent;
  }

  return found;
};

const strayFaults = ({ layout, routes }: Pick<Plan, "layout" | "routes">) =>
  [...routes.values()].flatMap((route) => {
    const home = new Set([
      ...boxesOf(layout, route.from),
      ...boxesOf(layout, route.to),
    ]);

    return layout.boxes
      .filter(
        (box) =>
          (box.kind === "block" || box.kind === "yard") &&
          !home.has(box.id) &&
          segmentsOf(route).some((segment) => isOver(spanOf(segment), box))
      )
      .map(({ id }) => `${nameOf(route)} runs through ${id}`);
  });

const endFaults = ({ layout, routes }: Pick<Plan, "layout" | "routes">) => {
  const boxes = new Map(layout.boxes.map((box) => [box.id, box]));

  const rectOf = (end: string) => {
    const tile = layout.tiles.get(end);

    return tile === undefined
      ? boxes.get(end)
      : ({
          height: tile.height + 3,
          width: ICON + 2,
          x: tile.centre - ICON / 2 - 1,
          y: tile.top - 1,
        } satisfies Rect);
  };

  return [...routes.values()].flatMap((route) =>
    (
      [
        [route.from, route.points[0]],
        [route.to, route.points.at(-1)],
      ] as const
    ).flatMap(([end, point]) => {
      const rect = rectOf(end);

      return rect !== undefined &&
        point !== undefined &&
        isWithin({ height: 0, width: 0, x: point[0], y: point[1] }, rect)
        ? []
        : [`${nameOf(route)} does not reach ${end}`];
    })
  );
};

const isHeldBy = (parent: Rect | null | undefined, rects: readonly Rect[]) =>
  parent === null ||
  (parent !== undefined && rects.every((rect) => isWithin(rect, parent)));

const placeFaults = ({ layout }: Pick<Plan, "layout">, measure: Measure) => {
  const tiles = [...layout.tiles.values()];
  const boxes = new Map(layout.boxes.map((box) => [box.id, box]));

  const standing = [
    ...tiles.map((tile) => ({ rect: iconOf(tile), what: `icon ${tile.id}` })),
    ...tiles.map((tile) => ({
      rect: wordsOf(tile),
      what: `words of ${tile.id}`,
    })),
    ...layout.boxes.flatMap((box) =>
      saidIn(box, measure).map((rect) => ({ rect, what: `words of ${box.id}` }))
    ),
  ].toSorted((a, b) => a.rect.y - b.rect.y);

  const onEachOther = standing.flatMap(({ rect, what }, at) => {
    const found: string[] = [];

    for (const other of standing.slice(at + 1)) {
      if (other.rect.y >= rect.y + rect.height) {
        break;
      }

      if (isOver(rect, other.rect)) {
        found.push(`the ${what} lies on the ${other.what}`);
      }
    }

    return found;
  });

  const whole = { height: layout.height, width: layout.width, x: 0, y: 0 };

  const outside = [
    ...tiles.map((tile) => ({
      name: tile.id,
      parent: tile.parent,
      rects: [iconOf(tile), wordsOf(tile)],
    })),
    ...layout.boxes.map((box) => ({
      name: box.id,
      parent: box.parent,
      rects: [box],
    })),
  ].flatMap(({ name, parent, rects }) => [
    ...(isHeldBy(parent === null ? null : boxes.get(parent), rects)
      ? []
      : [`${name} stands out of ${parent}`]),
    ...(isHeldBy(whole, rects) ? [] : [`${name} stands out of the map`]),
  ]);

  const crowded = layout.boxes.flatMap((box, at) =>
    layout.boxes
      .slice(at + 1)
      .flatMap((other) =>
        other.parent === box.parent && isOver(box, other)
          ? [`${box.id} lies on ${other.id}`]
          : []
      )
  );

  return [...onEachOther, ...outside, ...crowded];
};

/**
 * Everything on a plan that breaks a rule of the map: a line through an icon, a word or the edge of
 * a box, two lines on each other, two names on each other, and what stands out of its box.
 */
export const faultsOf = (plan: Plan, measure: Measure) => {
  const told = new Set(
    [...plan.dropped.values()].flat().map((line) => line.id)
  );

  return [
    ...placeFaults(plan, measure),
    ...lineFaults(plan, measure),
    ...strayFaults(plan),
    ...endFaults(plan),
    ...[...plan.lines.keys()].flatMap((id) =>
      plan.routes.has(id) || told.has(id)
        ? []
        : [`line ${id} is not drawn and nothing says so`]
    ),
  ];
};
