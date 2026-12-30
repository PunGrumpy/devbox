import { createHeap } from "@/lib/cheapest";
import { ICON } from "@/lib/topology-boxes";
import type { Box, Rect, Tile } from "@/lib/topology-boxes";
import {
  after,
  BETWEEN,
  CLEAR,
  createField,
  DOWN,
  eachAcross,
  eachDown,
  LEFT,
  RIGHT,
  UP,
  ZONE_DOOR,
} from "@/lib/topology-field";
import type { Field, Grid } from "@/lib/topology-field";
import type { Layout } from "@/lib/topology-layout";
import type { Wire } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";

/** A place on the map, in px. */
export type Point = readonly [x: number, y: number];

/** What a line leads from and to. */
export type Lead = Pick<Wire, "from" | "id" | "isMay" | "to">;

/** A line as it runs, from where it leaves to where it points. */
export interface Route extends Lead {
  /** Every crossing of lanes it comes through, in order. */
  readonly nodes: readonly number[];
  readonly points: readonly Point[];
  /** What the side of the thing cost that it leaves from. */
  readonly startCost: number;
}

/** How far two lines that run beside each other are apart, at the least. */
export const APART = 7;

const COST = {
  below: 20,
  bend: 34,
  cross: 46,
  late: 24,
  offset: 24,
  share: 0.3,
  side: 40,
  under: 130,
  zone: 3,
};

const ON_KIN = 2;
const LEVEL = 1;
const UPRIGHT = 2;
const SHUT = 3;

const back = (way: number) => (way + 2) % 4;
const isLevel = (way: number) => way % 2 === 0;

const towards = ([ax, ay]: Point, [bx, by]: Point) => {
  if (ax === bx) {
    return by > ay ? DOWN : UP;
  }

  return bx > ax ? RIGHT : LEFT;
};

const over = (way: number) => (isLevel(way) ? UPRIGHT : LEVEL);

interface Port {
  readonly cost: number;
  readonly node: number;
  readonly out: number;
  readonly tip: Point;
}

const isSame = (a: Point | undefined, b: Point | undefined) =>
  a?.[0] === b?.[0] && a?.[1] === b?.[1];

const isBetween = (before: Point, point: Point, next: Point) =>
  (before[0] === point[0] && point[0] === next[0]) ||
  (before[1] === point[1] && point[1] === next[1]);

const turnsOf = (points: readonly Point[]) => {
  const apart = points.filter((point, at) => !isSame(point, points[at - 1]));

  return apart.filter((point, at) => {
    const [before, next] = [apart[at - 1], apart[at + 1]];

    return (
      before === undefined ||
      next === undefined ||
      !isBetween(before, point, next)
    );
  });
};

const around = (points: readonly Point[]) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];

  return {
    height: Math.max(...ys) - y,
    width: Math.max(...xs) - x,
    x,
    y,
  } satisfies Rect;
};

const createPorts = (layout: Layout, field: Field) => {
  const boxes = new Map(layout.boxes.map((box) => [box.id, box]));

  const besideTile = (tile: Tile) => {
    const { centre, height, top } = tile;
    const region = field.regionOf(tile);
    const middle = top + ICON / 2;
    const [left, right] = [centre - ICON / 2, centre + ICON / 2];
    const foot = top + height;

    return [0, -10, 10].flatMap((off) => {
      const cost = off === 0 ? 0 : COST.offset;

      return [
        {
          cost,
          at: [right + CLEAR, middle + off],
          out: RIGHT,
          tip: [right, middle + off],
        },
        {
          cost,
          at: [left - CLEAR, middle + off],
          out: LEFT,
          tip: [left, middle + off],
        },
        {
          cost,
          at: [centre + off, top - CLEAR],
          out: UP,
          tip: [centre + off, top],
        },
        {
          at: [centre + off, foot + CLEAR],
          cost: cost + COST.below,
          out: DOWN,
          tip: [centre + off, foot + 2],
        },
      ].flatMap(
        ({ at: [x = 0, y = 0], tip: [tipX = 0, tipY = 0], ...port }) => {
          const node = field.nodeAt(region, x, y);

          return node === -1
            ? []
            : [{ ...port, node, tip: [tipX, tipY] } satisfies Port];
        }
      );
    });
  };

  const besideBox = (box: Box) => {
    const grid = field.gridIn(
      box.kind === "zone" ? (box.parent ?? BETWEEN) : BETWEEN
    );

    if (grid === undefined) {
      return [];
    }

    const { first, xs, ys } = grid;
    const [right, bottom] = [box.x + box.width, box.y + box.height];
    const above = after(ys, box.y - 5) - 1;
    const middle = box.x + box.width / 2;

    const top = xs.flatMap((x, i) =>
      above >= 0 && x > box.x + 40 && x < right - 20
        ? [
            {
              cost: Math.abs(x - middle) / 12,
              node: first + i * ys.length + above,
              out: UP,
              tip: [x, box.y],
            } satisfies Port,
          ]
        : []
    );

    const sides = [
      { column: after(xs, box.x - 5) - 1, out: LEFT, x: box.x },
      { column: after(xs, right + 5), out: RIGHT, x: right },
    ].filter(({ column }) => column >= 0 && column < xs.length);

    return [
      ...top,
      ...ys.flatMap((y, j) =>
        y > box.y + 30 && y < bottom - 20
          ? sides.map(
              ({ column, out, x }) =>
                ({
                  out,
                  cost: COST.side + Math.abs(y - box.y - ZONE_DOOR) / 4,
                  node: first + column * ys.length + j,
                  tip: [x, y],
                }) satisfies Port
            )
          : []
      ),
    ];
  };

  return (end: string) => {
    const tile = layout.tiles.get(end);

    if (tile !== undefined) {
      return besideTile(tile);
    }

    const box = boxes.get(end);

    return box === undefined ? [] : besideBox(box);
  };
};

interface Walked {
  readonly edge: number;
  readonly length: number;
  readonly node: number;
  readonly way: number;
}

const spreadOf = ([ax, ay]: Point, [bx, by]: Point) => {
  const isAcross = ay === by;
  const [wide, tall] = [Math.abs(ax - bx), Math.abs(ay - by)];
  const long = 2 * APART - 2;

  return {
    height: isAcross ? 2 * APART : tall + long,
    width: isAcross ? wide + long : 2 * APART,
    x: Math.min(ax, bx) - APART + (isAcross ? 1 : 0),
    y: Math.min(ay, by) - APART + (isAcross ? 0 : 1),
  } satisfies Rect;
};

const MIXED = -1;

const createKin = () => {
  const numbers = new Map<string, number>();

  return (name: string) => {
    const number = numbers.get(name) ?? numbers.size + 1;

    numbers.set(name, number);

    return number;
  };
};

const createTracks = ({ gate, gridOf, grids, size, xOf, yOf }: Field) => {
  const beside = {
    from: new Int16Array(size * 2),
    to: new Int16Array(size * 2),
  };

  const along = {
    from: new Int16Array(size * 2),
    to: new Int16Array(size * 2),
  };

  const kin = createKin();
  const taken = new Uint8Array(size);

  const walks = {
    from: new Map<Route, readonly Walked[]>(),
    to: new Map<Route, readonly Walked[]>(),
  };

  let routes: Route[] = [];

  const gridAt = (node: number) => grids[gridOf[node] ?? 0];

  const pointAt = (node: number) =>
    [xOf[node] ?? 0, yOf[node] ?? 0] satisfies Point;

  const wayBetween = (from: number, to: number) =>
    towards(pointAt(from), pointAt(to));

  const edgeTo = (node: number, way: number) => {
    const far = isLevel(way) ? (gridAt(node)?.ys.length ?? 0) : 1;
    const isAhead = way === RIGHT || way === DOWN;

    return (isAhead ? node : node - far) * 2 + (way % 2);
  };

  const lengthOf = (from: number, to: number) =>
    Math.abs((xOf[to] ?? 0) - (xOf[from] ?? 0)) +
    Math.abs((yOf[to] ?? 0) - (yOf[from] ?? 0));

  const edgeOf = (from: number, to: number) =>
    Math.min(from, to) * 2 + (isLevel(wayBetween(from, to)) ? 0 : 1);

  const isGate = (from: number, to: number) => gate[from] === to;

  const kinOf = ({ from, id, isMay, to }: Lead) => ({
    from: kin(`${isMay ? "may" : "known"} ${from}`),
    to: kin(isMay ? `alone ${id}` : `to ${to}`),
  });

  const mark = (
    marks: typeof along,
    edge: number,
    own: ReturnType<typeof kinOf>
  ) => {
    for (const side of ["from", "to"] as const) {
      const had = marks[side][edge];

      marks[side][edge] = had === 0 || had === own[side] ? own[side] : MIXED;
    }
  };

  const markBeside = (
    grid: Grid | undefined,
    { from: [ax, ay], to: [bx, by] }: { from: Point; to: Point },
    own: ReturnType<typeof kinOf>
  ) => {
    if (grid === undefined) {
      return;
    }

    const each = ay === by ? eachAcross : eachDown;

    each(grid, spreadOf([ax, ay], [bx, by]), (edge) => {
      mark(beside, edge, own);
    });
  };

  const markOf = (
    before: number | undefined,
    node: number,
    next: number | undefined
  ) => {
    if (before === undefined || next === undefined) {
      return SHUT;
    }

    const come = isGate(before, node) ? null : wayBetween(before, node);
    const go = isGate(node, next) ? null : wayBetween(node, next);
    const way = come ?? go ?? RIGHT;

    if (come !== null && go !== null && come !== go) {
      return SHUT;
    }

    return isLevel(way) ? LEVEL : UPRIGHT;
  };

  const add = (route: Route) => {
    const { nodes } = route;
    const own = kinOf(route);

    routes = [...routes, route];

    for (const [at, node] of nodes.entries()) {
      const next = nodes[at + 1];
      const use = markOf(nodes[at - 1], node, next);
      const had = taken[node];

      taken[node] = had === 0 || had === use ? use : SHUT;

      if (next !== undefined && !isGate(node, next)) {
        const edge = edgeOf(node, next);

        mark(along, edge, own);
        markBeside(
          gridAt(node),
          { from: pointAt(node), to: pointAt(next) },
          own
        );
      }
    }

    for (const [node = 0, tip = pointAt(node)] of [
      [nodes[0], route.points[0]],
      [nodes.at(-1), route.points.at(-1)],
    ] as const) {
      const edge = edgeTo(node, towards(pointAt(node), tip));

      mark(along, edge, own);
      markBeside(gridAt(node), { from: pointAt(node), to: tip }, own);
    }
  };

  const isRun = (edge: number) => along.from[edge] !== 0;

  const isCrowded = (edge: number) => {
    const isUpright = edge % 2 === 1;
    const node = (edge - (edge % 2)) / 2;
    const grid = gridAt(node);

    if (grid === undefined) {
      return true;
    }

    const next = isUpright ? node + 1 : node + grid.ys.length;

    const near = spreadOf(pointAt(node), pointAt(next));
    const each = isUpright ? eachDown : eachAcross;
    let isNear = false;

    each(grid, near, (other) => {
      const beyond = (other - (other % 2)) / 2;

      isNear ||=
        isRun(other) &&
        (isUpright ? xOf[beyond] !== xOf[node] : yOf[beyond] !== yOf[node]);
    });

    return isNear;
  };

  const isDoorFree = ({ node, out }: Port) =>
    taken[node] === 0 && beside.from[edgeTo(node, back(out))] === 0;

  const walkOf = (route: Route, end: keyof typeof along) => {
    const had = walks[end].get(route);

    if (had !== undefined) {
      return had;
    }

    const nodes = end === "from" ? route.nodes : route.nodes.toReversed();
    const walk: Walked[] = [];
    let length = 0;

    for (const [at, node] of nodes.entries()) {
      const next = nodes[at + 1];

      if (next !== undefined && !isGate(node, next)) {
        length += lengthOf(node, next);
        walk.push({
          length,
          edge: edgeOf(node, next),
          node: next,
          way: wayBetween(node, next),
        });
      }
    }

    walks[end].set(route, walk);

    return walk;
  };

  const sharedOn = (route: Route, end: keyof typeof along, own: number) => {
    const walk = walkOf(route, end);
    const last = walk.findIndex(({ edge }) => along[end][edge] !== own);

    return last === -1 ? walk : walk.slice(0, last);
  };

  return {
    add,
    beside,
    isCrowded,
    isDoorFree,
    isRun,
    kinOf,
    sharedOn,
    taken,
    routes: () => routes,
  };
};

interface Origin {
  readonly port: Port | null;
  readonly route: Route | null;
}

interface Goal extends Origin {
  readonly cost: number;
  readonly node: number;
  readonly out: number;
}

const NO_ORIGIN = { port: null, route: null } satisfies Origin;

const tipOf = ({ port, route }: Origin, end: 0 | -1) =>
  port?.tip ?? route?.points.at(end);

const upTo = ({ route }: Origin, node: number) =>
  route === null ? [] : route.nodes.slice(0, route.nodes.indexOf(node));

const past = ({ node, route }: Goal) =>
  route === null ? [] : route.nodes.slice(route.nodes.indexOf(node) + 1);

interface Found {
  end: { readonly goal: Goal; readonly key: number } | null;
  least: number;
}

/**
 * Draws lines at right angles between the icons and the boxes of `layout`, each the cheapest way
 * along the lanes that the layout left free. So a line cannot come through an icon or a word: no
 * lane leads there. Two lines share a way only where they start or end at the same thing. A line
 * with no way left is not drawn, and `route` says null.
 */
export const createRouter = (layout: Layout, measure: Measure) => {
  const field = createField(layout, measure);
  const { gate, gridOf, grids, price, size, xOf, yOf, zoneOf, zones } = field;
  const portsOf = createPorts(layout, field);
  const best = new Float64Array(size * 4);
  const sums = new Float64Array(size * 4);
  const came = new Int32Array(size * 4);
  const round = new Int32Array(size * 4);
  const heap = createHeap();
  let rounds = 0;
  let tracks = createTracks(field);

  const pointAt = (node: number) =>
    [xOf[node] ?? 0, yOf[node] ?? 0] satisfies Point;

  const rowsIn = Int32Array.from(grids, ({ ys }) => ys.length);
  const goalAt = new Uint8Array(size);
  let ends: Rect = { height: 0, width: 0, x: 0, y: 0 };

  const leftFrom = (node: number) => {
    const [x, y] = [xOf[node] ?? 0, yOf[node] ?? 0];

    return (
      Math.max(ends.x - x, 0, x - ends.x - ends.width) +
      Math.max(ends.y - y, 0, y - ends.y - ends.height)
    );
  };

  const visit = (key: number, cost: number, from: number) => {
    if (round[key] === rounds && cost >= (best[key] ?? 0)) {
      return false;
    }

    const sum = cost + leftFrom((key - (key % 4)) / 4);

    round[key] = rounds;
    best[key] = cost;
    sums[key] = sum;
    came[key] = from;
    heap.push(sum, key);

    return true;
  };

  const homeOf = (end: string) => layout.tiles.get(end)?.parent ?? end;

  const originsOf = (lead: Lead, isOpen: (node: number) => boolean) => {
    const origins = new Map<number, Origin>();

    for (const port of portsOf(lead.from)) {
      const key = port.node * 4 + port.out;

      if (tracks.isDoorFree(port) && visit(key, port.cost, -1)) {
        origins.set(key, { port, route: null });
      }
    }

    const isKin = ({ from, isMay }: Route) =>
      from === lead.from && isMay === lead.isMay;

    const own = tracks.kinOf(lead).from;

    for (const route of tracks.routes().filter(isKin)) {
      for (const { length, node, way } of tracks.sharedOn(route, "from", own)) {
        const key = node * 4 + way;

        if (
          isOpen(node) &&
          visit(key, route.startCost + length * COST.share, -1)
        ) {
          origins.set(key, { port: null, route });
        }
      }
    }

    return origins;
  };

  const goalsOf = (lead: Lead, isOpen: (node: number) => boolean) => {
    const isTop = layout.tiles.get(lead.to)?.parent === null;
    const isKin = ({ isMay, to }: Route) => to === lead.to && !isMay;

    const own = portsOf(lead.to).flatMap((port) =>
      tracks.isDoorFree(port)
        ? [
            {
              port,
              cost: port.cost + (port.out === DOWN && !isTop ? COST.under : 0),
              node: port.node,
              out: port.out,
              route: null,
            } satisfies Goal,
          ]
        : []
    );

    const kin = lead.isMay ? [] : tracks.routes().filter(isKin);
    const name = tracks.kinOf(lead).to;
    const shared = new Map<number, Goal>();

    for (const route of kin) {
      for (const { length, node, way } of tracks.sharedOn(route, "to", name)) {
        const key = node * 4 + way;
        const cost = length * COST.share;

        if (cost < (shared.get(key)?.cost ?? Infinity)) {
          shared.set(key, { cost, node, route, out: way, port: null });
        }
      }
    }

    return Map.groupBy(
      [...own, ...shared.values()].filter(({ node }) => isOpen(node)),
      ({ node }) => node
    );
  };

  const dearIn = (lead: Lead) => {
    const homes = new Set([homeOf(lead.from), homeOf(lead.to)]);

    return [1, ...zones.map((id) => (homes.has(id) ? 1 : COST.zone))];
  };

  const search = (lead: Lead) => {
    rounds += 1;
    heap.clear();

    const [first, last] = [lead.from, lead.to].map(field.homeOf);
    const open = new Set([grids.length - 1, first, last]);

    const isOpen = (node: number) => open.has(gridOf[node] ?? 0);
    const goals = goalsOf(lead, isOpen);

    goalAt.fill(0);

    for (const [node, some] of goals) {
      goalAt[node] = some.some(({ route }) => route !== null) ? ON_KIN : 1;
    }

    ends = around([...goals.keys()].map(pointAt));

    const origins = originsOf(lead, isOpen);
    const dear = dearIn(lead);
    const { beside, isCrowded, isRun, kinOf, taken } = tracks;
    const kin = kinOf(lead);

    const found: Found = { end: null, least: Infinity };

    const isParted = (key: number) =>
      came[key] === -1 && origins.get(key)?.route !== null;

    const reach = (key: number, node: number, cost: number) => {
      const way = key % 4;

      for (const goal of goals.get(node) ?? []) {
        const isStraight = way === back(goal.out);
        const late = goal.port === null ? 0 : COST.late;
        const turn = isStraight ? 0 : COST.bend + late;
        const sum = cost + goal.cost + turn;
        const isWhole = goal.route !== null && isParted(key);

        if (way !== goal.out && sum < found.least && !isWhole) {
          found.least = sum;
          found.end = { goal, key };
        }
      }
    };

    const passGate = (key: number, other: number, cost: number) => {
      const way = key % 4;
      const from = came[key] ?? -1;
      const use = taken[other];

      const isBack =
        first !== last &&
        (gridOf[other] === first || gridOf[(key - way) / 4] === last);

      const isFree = use === 0 || use === over(way);

      if (
        !isBack &&
        isFree &&
        (from - (from % 4)) / 4 !== other &&
        isOpen(other)
      ) {
        visit(other * 4 + way, cost, key);
      }
    };

    const isKinFree = (edge: number, next: number, isOnKin: boolean) => {
      const isParting = isOnKin && beside.from[edge] === kin.from;
      const isMeeting = beside.to[edge] === kin.to && goalAt[next] === ON_KIN;

      return (isParting || isMeeting) && !isRun(edge) && !isCrowded(edge);
    };

    const stepTo = (key: number, next: number, cost: number) => {
      const way = key % 4;
      const node = (key - way) / 4;
      const isAhead = next === RIGHT || next === DOWN;
      const far = isLevel(next) ? (rowsIn[gridOf[node] ?? 0] ?? 0) : 1;
      const to = isAhead ? node + far : node - far;
      const edge = (isAhead ? node : to) * 2 + (next % 2);
      const long = (price[edge] ?? Infinity) * (dear[zoneOf[edge] ?? 0] ?? 1);

      if (
        long !== Infinity &&
        (beside.from[edge] === 0 || isKinFree(edge, to, isParted(key)))
      ) {
        visit(to * 4 + next, cost + long + (next === way ? 0 : COST.bend), key);
      }
    };

    const step = (key: number, node: number, cost: number) => {
      const way = key % 4;
      const use = taken[node];

      if (use !== 0 && !isParted(key)) {
        if (use === over(way)) {
          stepTo(key, way, cost + COST.cross);
        }

        return;
      }

      for (let next = 0; next < 4; next += 1) {
        if (next !== back(way)) {
          stepTo(key, next, cost);
        }
      }
    };

    while (heap.least() < found.least) {
      const sum = heap.least();
      const key = heap.pop();
      const node = (key - (key % 4)) / 4;
      const cost = best[key] ?? 0;

      if (sum <= (sums[key] ?? 0)) {
        const other = gate[node] ?? -1;

        if (goalAt[node] !== 0) {
          reach(key, node, cost);
        }

        if (other !== -1) {
          passGate(key, other, cost);
        }

        step(key, node, cost);
      }
    }

    return found.end === null ? null : { ...found.end, origins };
  };

  const wayTo = (last: number) => {
    const nodes: number[] = [];
    let first = last;

    for (let key = last; key !== -1; key = came[key] ?? -1) {
      nodes.push(Math.floor(key / 4));
      first = key;
    }

    return { first, nodes: nodes.toReversed() };
  };

  const route = (lead: Lead) => {
    const found = search(lead);

    if (found === null) {
      return null;
    }

    const { goal, key, origins } = found;
    const { first, nodes: own } = wayTo(key);
    const origin = origins.get(first) ?? NO_ORIGIN;
    const nodes = [...upTo(origin, own[0] ?? 0), ...own, ...past(goal)];
    const from = tipOf(origin, 0);
    const to = tipOf(goal, -1);

    if (from === undefined || to === undefined) {
      return null;
    }

    const made = {
      nodes,
      from: lead.from,
      id: lead.id,
      isMay: lead.isMay,
      points: turnsOf([from, ...nodes.map(pointAt), to]),
      startCost: origin.route?.startCost ?? origin.port?.cost ?? 0,
      to: lead.to,
    } satisfies Route;

    tracks.add(made);

    return made;
  };

  return {
    add: (made: Route) => {
      tracks.add(made);
    },
    clear: () => {
      tracks = createTracks(field);
    },
    route,
  };
};
