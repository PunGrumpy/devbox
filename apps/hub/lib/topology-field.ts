import { ICON, STATE_ROOM, TAB } from "@/lib/topology-boxes";
import type { Box, Rect, Tile } from "@/lib/topology-boxes";
import type { Layout } from "@/lib/topology-layout";
import type { Measure } from "@/lib/topology-text";

/** The ways a line can go. The ones that are even are level. */
export const RIGHT = 0;
export const DOWN = 1;
export const LEFT = 2;
export const UP = 3;

/** How far a line keeps from an icon. */
export const CLEAR = 8;

/** How far under the top of a zone a line may come in from the side, past the zone's name. */
export const ZONE_DOOR = 34;

const HUG = 2.5;
const HUGS = 12;
const ON_EDGE = 3;
const FROM_CORNER = 24;
const BESIDE = 10;

/** The region of the map between its boxes. */
export const BETWEEN = "";

/**
 * Where the lanes of one region cross, numbered column by column from `first`. The way from a
 * crossing to the next at its right is the edge `crossing * 2`, and the way down is the one after.
 */
export interface Grid {
  readonly first: number;
  readonly xs: readonly number[];
  readonly ys: readonly number[];
}

interface Ground {
  readonly edges: readonly Rect[];
  readonly region: string;
  readonly shields: readonly Rect[];
  readonly walls: readonly Rect[];
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly zones: readonly Box[];
}

const ascending = (numbers: Iterable<number>) =>
  [...new Set(numbers)].toSorted((a, b) => a - b);

/** The first place in `sorted` whose number is over `than`. */
export const after = (sorted: readonly number[], than: number) => {
  let [low, high] = [0, sorted.length];

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if ((sorted[middle] ?? 0) > than) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
};

/** Every level edge of `grid` that comes into `rect`. */
export const eachAcross = (
  { first, xs, ys }: Grid,
  { height, width, x, y }: Rect,
  change: (edge: number) => void
) => {
  const [from, to] = [after(ys, y), after(ys, y + height - 0.01)];

  for (
    let i = Math.max(0, after(xs, x) - 1);
    i < xs.length && (xs[i] ?? 0) < x + width;
    i += 1
  ) {
    for (let j = from; j < to; j += 1) {
      change((first + i * ys.length + j) * 2);
    }
  }
};

/** Every upright edge of `grid` that comes into `rect`. */
export const eachDown = (
  { first, xs, ys }: Grid,
  { height, width, x, y }: Rect,
  change: (edge: number) => void
) => {
  const [from, to] = [after(xs, x), after(xs, x + width - 0.01)];

  for (let i = from; i < to; i += 1) {
    for (
      let j = Math.max(0, after(ys, y) - 1);
      j < ys.length && (ys[j] ?? 0) < y + height;
      j += 1
    ) {
      change((first + i * ys.length + j) * 2 + 1);
    }
  }
};

const shieldsOf = (tile: Tile) => [
  {
    height: ICON + 2 * (CLEAR - 1),
    width: ICON + 2 * (CLEAR - 1),
    x: tile.centre - ICON / 2 - CLEAR + 1,
    y: tile.top - CLEAR + 1,
  },
  {
    height: tile.height - ICON + CLEAR - 3,
    width: tile.width + 8,
    x: tile.centre - tile.width / 2 - 4,
    y: tile.top + ICON,
  } satisfies Rect,
];

const wordsIn = (box: Box, measure: Measure) => {
  const { about, kind, name, note, width, x, y } = box;
  const face = kind === "zone" ? "zone" : "title";
  const aside = about === null ? 0 : measure(about, "cap") + 8;

  const title = {
    height: TAB[kind] + 5,
    width: TAB[kind] + measure(name, face) + aside + 22,
    x: x - 1,
    y: y - 1,
  };

  const state = {
    height: 24,
    width: STATE_ROOM + 12,
    x: x + width - STATE_ROOM - 16,
    y: y + 7,
  };

  return [
    title,
    ...(kind === "block" ? [state] : []),
    ...(note === null
      ? []
      : [
          {
            height: note.height + 6,
            width: note.width + 12,
            x: note.x - 6,
            y: note.y - 3,
          },
        ]),
  ];
};

const tileLanes = (tiles: readonly Tile[]) => ({
  xs: tiles.flatMap(({ centre }) => [
    centre - ICON / 2 - CLEAR,
    centre - BESIDE,
    centre,
    centre + BESIDE,
    centre + ICON / 2 + CLEAR,
  ]),
  ys: tiles.flatMap(({ height, top }) => [
    top - CLEAR,
    top + ICON / 2 - BESIDE,
    top + ICON / 2,
    top + ICON / 2 + BESIDE,
    top + height + CLEAR,
  ]),
});

const regionsOf = ({ boxes, lanes, tiles }: Layout) => {
  const zones = Map.groupBy(
    boxes.filter(({ kind }) => kind === "zone"),
    ({ parent }) => parent ?? BETWEEN
  );

  const regions = new Map(
    boxes.map(({ id, kind, parent }) => {
      const own = kind === "net" ? BETWEEN : id;

      return [id, kind === "zone" ? (parent ?? BETWEEN) : own] as const;
    })
  );

  const regionOf = ({ parent }: Pick<Tile, "parent">) =>
    parent === null ? BETWEEN : (regions.get(parent) ?? BETWEEN);

  const tilesIn = Map.groupBy(tiles.values(), regionOf);

  const zoned = new Map(
    boxes.flatMap(({ id, kind, parent }) =>
      kind === "zone" ? [[id, parent ?? BETWEEN] as const] : []
    )
  );

  return {
    regionOf,
    homeOf: (end: string) => {
      const tile = tiles.get(end);

      return tile === undefined ? (zoned.get(end) ?? BETWEEN) : regionOf(tile);
    },
    inner: boxes.filter(({ kind }) => kind === "block" || kind === "yard"),
    lanesIn: (region: string) => lanes.get(region) ?? { xs: [], ys: [] },
    tilesIn: (region: string) => tilesIn.get(region) ?? [],
    zonesIn: (region: string) => zones.get(region) ?? [],
  };
};

const isInside = (from: number, long: number) => (at: number) =>
  at > from + FROM_CORNER && at < from + long - FROM_CORNER;

const groundsOf = (layout: Layout, measure: Measure) => {
  const { boxes, height, width } = layout;
  const parts = regionsOf(layout);
  const gates = { xs: new Set<number>(), ys: new Set<number>() };

  const inner = parts.inner.map((box) => {
    const tiles = parts.tilesIn(box.id);
    const lanes = parts.lanesIn(box.id);
    const sides = tileLanes(tiles);
    const zones = parts.zonesIn(box.id);
    const doors = zones.map(({ y }) => y + ZONE_DOOR);

    if (box.kind === "block") {
      for (const x of [...lanes.xs, ...tiles.map(({ centre }) => centre)]) {
        gates.xs.add(x);
      }

      for (const y of [...doors, ...tiles.map(({ top }) => top + ICON / 2)]) {
        gates.ys.add(y);
      }
    } else {
      for (const y of lanes.ys) {
        gates.ys.add(y);
      }
    }

    return {
      edges: [box, ...zones],
      region: box.id,
      shields: [
        ...tiles.flatMap(shieldsOf),
        ...[box, ...zones].flatMap((each) => wordsIn(each, measure)),
      ],
      walls: [],
      xs: [box.x, ...lanes.xs, ...sides.xs, box.x + box.width],
      ys: [box.y, ...lanes.ys, ...sides.ys, ...doors, box.y + box.height],
      zones,
    } satisfies Ground;
  });

  const tiles = parts.tilesIn(BETWEEN);
  const lanes = parts.lanesIn(BETWEEN);
  const sides = tileLanes(tiles);
  const nets = boxes.filter(({ kind }) => kind === "net");

  const between = {
    edges: nets,
    region: BETWEEN,
    shields: [
      ...tiles.flatMap(shieldsOf),
      ...nets.flatMap((net) => wordsIn(net, measure)),
    ],
    walls: parts.inner,
    xs: [
      ...lanes.xs,
      ...sides.xs,
      ...gates.xs,
      ...parts.inner.flatMap((box) => [box.x, box.x + box.width]),
    ].filter((x) => x >= 0 && x <= width),
    ys: [
      ...lanes.ys,
      ...sides.ys,
      ...gates.ys,
      ...parts.inner.flatMap((box) => [box.y, box.y + box.height]),
    ].filter((y) => y >= 0 && y <= height),
    zones: [],
  } satisfies Ground;

  return { grounds: [...inner, between], ...parts };
};

const numbered = (grounds: readonly Ground[]) => {
  let size = 0;

  const grids = grounds.map(({ xs, ys }) => {
    const [columns, rows] = [ascending(xs), ascending(ys)];
    const first = size + rows.length;

    size = first + columns.length * rows.length;

    return { first, xs: columns, ys: rows } satisfies Grid;
  });

  return { grids, size };
};

const placeOf = (sorted: readonly number[], number: number) => {
  const at = after(sorted, number - 0.5);

  return Math.abs((sorted[at] ?? Infinity) - number) < 0.5 ? at : -1;
};

/**
 * The lanes of a layout as one graph. The way along an edge costs its length, and more beside the
 * edge of a box. An edge that would come through an icon, a word or a wall costs infinity.
 */
export const createField = (layout: Layout, measure: Measure) => {
  const { grounds, homeOf, inner, regionOf } = groundsOf(layout, measure);
  const { grids, size } = numbered(grounds);
  const gate = new Int32Array(size).fill(-1);
  const gridOf = new Uint8Array(size);
  const price = new Float64Array(size * 2).fill(Infinity);
  const xOf = new Float64Array(size);
  const yOf = new Float64Array(size);
  const zoneOf = new Uint8Array(size * 2);
  const zones: string[] = [];

  const shut = (edge: number) => {
    price[edge] = Infinity;
  };

  const raise = (edge: number) => {
    price[edge] = (price[edge] ?? 0) * HUG;
  };

  const measured = ({ first, xs, ys }: Grid, index: number) => {
    for (const [i, x] of xs.entries()) {
      for (const [j, y] of ys.entries()) {
        const node = first + i * ys.length + j;

        gridOf[node] = index;
        xOf[node] = x;
        yOf[node] = y;
        price[node * 2] = (xs[i + 1] ?? Infinity) - x;
        price[node * 2 + 1] = (ys[j + 1] ?? Infinity) - y;
      }
    }
  };

  const edged = (grid: Grid, { height, width, x, y }: Rect) => {
    for (const top of [y, y + height]) {
      eachAcross(grid, { width, x, height: 2 * HUGS, y: top - HUGS }, raise);
      eachAcross(
        grid,
        { width, x, height: 2 * ON_EDGE, y: top - ON_EDGE },
        shut
      );
    }

    for (const side of [x, x + width]) {
      eachDown(grid, { height, y, width: 2 * HUGS, x: side - HUGS }, raise);
      eachDown(
        grid,
        { height, y, width: 2 * ON_EDGE, x: side - ON_EDGE },
        shut
      );
    }
  };

  for (const [index, ground] of grounds.entries()) {
    const grid = grids[index];

    if (grid === undefined) {
      break;
    }

    measured(grid, index);

    for (const box of ground.edges) {
      edged(grid, box);
    }

    for (const zone of ground.zones) {
      zones.push(zone.id);

      const mark = (edge: number) => {
        zoneOf[edge] = zones.length;
      };

      eachAcross(grid, zone, mark);
      eachDown(grid, zone, mark);
    }

    for (const shield of ground.shields) {
      eachAcross(grid, shield, shut);
      eachDown(grid, shield, shut);
    }

    for (const { height, width, x, y } of ground.walls) {
      eachAcross(
        grid,
        { width, x, height: height + 2 * ON_EDGE, y: y - ON_EDGE },
        shut
      );
      eachDown(
        grid,
        { height, y, width: width + 2 * ON_EDGE, x: x - ON_EDGE },
        shut
      );
    }
  }

  const gridIn = new Map(
    grounds.flatMap(({ region }, index) => {
      const grid = grids[index];

      return grid === undefined ? [] : [[region, grid] as const];
    })
  );

  const nodeAt = (region: string, x: number, y: number) => {
    const grid = gridIn.get(region);

    if (grid === undefined) {
      return -1;
    }

    const [i, j] = [placeOf(grid.xs, x), placeOf(grid.ys, y)];

    return i === -1 || j === -1 ? -1 : grid.first + i * grid.ys.length + j;
  };

  for (const { height, id, width, x, y } of inner) {
    const join = (atX: number, atY: number) => {
      const [inside, outside] = [
        nodeAt(id, atX, atY),
        nodeAt(BETWEEN, atX, atY),
      ];

      if (inside !== -1 && outside !== -1) {
        gate[inside] = outside;
        gate[outside] = inside;
      }
    };

    for (const each of (gridIn.get(id)?.xs ?? []).filter(isInside(x, width))) {
      join(each, y);
      join(each, y + height);
    }

    for (const each of (gridIn.get(id)?.ys ?? []).filter(isInside(y, height))) {
      join(x, each);
      join(x + width, each);
    }
  }

  return {
    gate,
    gridOf,
    grids,
    nodeAt,
    price,
    regionOf,
    size,
    xOf,
    yOf,
    zoneOf,
    zones,
    gridIn: (region: string) => gridIn.get(region),
    homeOf: (end: string) => {
      const region = homeOf(end);

      return Math.max(
        0,
        grounds.findIndex((each) => each.region === region)
      );
    },
  };
};

export type Field = ReturnType<typeof createField>;
