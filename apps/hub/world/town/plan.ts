import { PLACES } from "@/world/engine/few";
import { smooth } from "@/world/engine/motion";
import { holds } from "@/world/engine/seating";
import type {
  Box,
  Layout,
  Lens,
  Place,
  Pose,
  Room,
  Scene,
  Seats,
  Sight,
  Stand,
  Vec2,
  Vec3,
} from "@/world/engine/types";
import {
  add,
  APART,
  bestDraft,
  LONE,
  MARGIN,
  ROAD_WIDE,
  SCALE,
  sizesFor,
  SLIPS,
  SLOT,
  STRIP,
  TOP,
} from "@/world/town/drafts";
import type { Draft, Machine, Sized, Strip } from "@/world/town/drafts";
import {
  BENCH_ROW,
  EDGE,
  FRONT_AT,
  REST,
  SEAT,
  standingOf,
} from "@/world/town/lots";
import { wayIn } from "@/world/town/way";
import type { Street, Yard } from "@/world/town/way";

export interface Bench {
  readonly host: string | null;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** A piece of the ground by its middle. */
export interface Patch {
  readonly d: number;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** A floor that is paved, by its middle, and how high it lies. */
export interface Level extends Patch {
  readonly y: number;
}

/** The lot of one machine. `x` and `z` are its back left corner. */
export interface Lot {
  readonly at: number;
  readonly benches: readonly Bench[];
  readonly counter: number;
  readonly d: number;
  readonly mat: Patch | null;
  readonly room: Room;
  readonly standing: Room["kind"];
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** Shelves by the road, with how many places each has side by side, and how many lie on one another. */
export interface Rack extends Patch {
  readonly columns: number;
  readonly high: number;
}

/** What `Site` says of heights. */
export interface Heights {
  /** How deep the block goes that it all stands on. */
  readonly deep: number;
  /** The floor of a lot, and the road, by how far they are over what is between. */
  readonly floor: number;
  readonly road: number;
}

/** How deep the back of a lot is and how deep a lane, for few machines or for many. */
export interface Depth {
  readonly counter: number;
  readonly lane: number;
}

/** Shelves by how high each is, and how far to the front. */
export type Tiers = readonly (readonly [high: number, front: number])[];

/** What one world makes of the plan that every town has. */
export interface Site {
  readonly few: Depth;
  readonly heights: Heights;
  /** What rises over the lots, or lies round them, and has to be in view as well. */
  readonly hullOf: (town: Ground) => readonly Vec3[];
  /** Whether merged work leaves on the left and people come from the right, for a view from the right. */
  readonly isMirrored: boolean;
  readonly lens: Lens;
  readonly many: Depth;
  readonly placesOf: (town: Ground) => readonly Place[];
  readonly sightsOf: (town: Ground) => readonly Sight[];
  readonly signsOf: (town: Ground) => readonly Box[];
  /** How high what stands on a lot is, about. */
  readonly tall: number;
  readonly tiers: { readonly board: Tiers; readonly shelves: Tiers };
}

export interface Town extends Layout, Ground {}

/** Where the lots and the stations of a town are. */
export interface Ground {
  /** The shelves of the Board, or null where no machine has one. */
  readonly board: Rack | null;
  /** Where what takes merged work away waits. */
  readonly bay: Patch;
  readonly d: number;
  /** The two floors that are paved, where they are not all of it and the road before it. */
  readonly floors?: readonly [Level, Level];
  readonly lanes: readonly number[];
  readonly lots: readonly Lot[];
  readonly road: Patch;
  /** How many rows of stalls there are. */
  readonly rows: number;
  /** The scale, and the shelves beside it. */
  readonly scale: Patch;
  readonly shelves: Rack;
  /** Where the slips of what is merged hang. */
  readonly slips: Patch;
  readonly w: number;
}

const seat = (x: number, z: number, y: number) =>
  ({ x, y, z, yaw: 0 }) satisfies Pose;

const NO_SEATS: Seats = { bench: [], front: [], rest: [] };

const between = (count: number, step: number) =>
  Array.from({ length: count }, (_, index) => (index - (count - 1) / 2) * step);

const benchAt = ({ machine, w }: Sized, x: number) =>
  x + w / 2 - (machine.isIdle ? 0 : SEAT / 2);

const seatsIn = (lot: Sized, floor: number, [x, z]: Vec2) =>
  ({
    bench: between(PLACES.bench, SEAT).map((off) =>
      seat(benchAt(lot, x) + off, z + 0.5, floor)
    ),
    front: Array.from({ length: PLACES.front }, (_, index) =>
      seat(
        x + lot.w - EDGE - (((index + 1) % PLACES.front) + 0.5) * SEAT,
        z + FRONT_AT,
        floor
      )
    ),
    rest: Array.from({ length: PLACES.rest }, (_, index) =>
      seat(
        x + EDGE + 0.1 + (index + 0.5) * REST,
        z + FRONT_AT - 0.12,
        floor + 0.03
      )
    ),
  }) satisfies Seats;

const lotAt = (lot: Sized, x: number, z: number, counter: number) => {
  const { d, machine, w } = lot;
  const { at, isIdle, room, standing } = machine;
  const from = z + counter;
  const isOpen = standing === "open";
  const wide = PLACES.rest * REST + 0.2;

  return {
    at,
    counter,
    d,
    room,
    standing,
    w,
    x,
    z,
    benches: isOpen
      ? [
          {
            host: null,
            w: (isIdle ? 1 : PLACES.bench) * SEAT - 0.1,
            x: benchAt(lot, x),
            z: from + 1.08,
          },
        ]
      : [],
    mat:
      isOpen && !isIdle
        ? { d: 1.3, w: wide, x: x + EDGE + wide / 2, z: from + FRONT_AT - 0.1 }
        : null,
  } satisfies Lot;
};

interface Laid {
  readonly floor: number;
  readonly lots: Lot[];
  readonly seats: Map<string, Seats>;
  readonly streets: Street[];
  readonly yards: Yard[];
}

const put = (laid: Laid, lot: Sized, counter: number, x: number, z: number) => {
  const { d, machine, w } = lot;
  const isOpen = machine.standing === "open";

  laid.lots.push(lotAt(lot, x, z, counter));
  laid.seats.set(
    machine.room.name,
    isOpen && !machine.isIdle
      ? seatsIn(lot, laid.floor, [x, z + counter])
      : NO_SEATS
  );

  if (isOpen) {
    laid.yards.push({ d, w, x, z, zone: z + counter + BENCH_ROW });
  }
};

const layRows = (
  laid: Laid,
  { across, rows }: Draft,
  { counter, lane }: { counter: number; lane: number }
) => {
  let z = TOP;

  for (const row of rows) {
    const deep = Math.max(...row.map(({ d }) => d));
    const spare = across - MARGIN * 2 - add(row.map(({ w }) => w));
    const gap = row.length > 1 ? spare / (row.length - 1) : 0;
    const passes = [MARGIN / 2, across - MARGIN / 2];
    let x = row.length > 1 ? MARGIN : MARGIN + spare / 2;

    for (const lot of row) {
      const isBack = lot.machine.standing === "open";

      put(laid, lot, counter, x, isBack ? z : z + deep - lot.d);
      x += lot.w + gap;
      passes.push(x - gap / 2);
    }

    z += deep + lane;
    laid.streets.push({ passes, z: z - lane / 2 });
  }

  if (rows.length === 0) {
    z = LONE;
    laid.streets.push({ passes: null, z: LONE - 0.6 });
  }

  return z;
};

const rackSlots = ({ columns, high, x, z }: Rack, tiers: Tiers) =>
  Array.from({ length: high }, (_, layer) =>
    tiers.flatMap(([y, off]) =>
      between(columns, SLOT).map(
        (across) =>
          ({
            x: x + across,
            y: y + layer * 0.27,
            yaw: 0,
            z: z + off,
          }) satisfies Pose
      )
    )
  ).flat();

const strips = (
  laid: Laid,
  { across, small }: Draft,
  strip: Strip,
  {
    counter,
    isMirrored,
    z,
  }: { counter: number; isMirrored: boolean; z: number }
) => {
  const middle = z + 1.15;
  const right = across - MARGIN;

  const slips = {
    ...SLIPS,
    x: right - SLIPS.w / 2,
    z: middle + 0.1,
  } satisfies Patch;

  const scale = {
    ...SCALE,
    x: slips.x - SLIPS.w / 2 - APART - SCALE.w / 2,
    z: middle + 0.12,
  } satisfies Patch;

  const shelves = {
    ...strip.shelves,
    d: 1.7,
    x: scale.x - SCALE.w / 2 - 0.12 - strip.shelves.w / 2,
    z: middle,
  } satisfies Rack;

  const board =
    strip.board === null
      ? null
      : ({
          ...strip.board,
          d: 1.5,
          x: MARGIN + strip.board.w / 2,
          z: middle,
        } satisfies Rack);

  const from = board === null ? MARGIN : board.x + board.w / 2 + 0.45;
  const until = shelves.x - shelves.w / 2 - 0.2;

  const gap = Math.max(
    0.15,
    (until - from - add(small.map(({ w }) => w))) / (small.length + 1)
  );

  const passes = [MARGIN / 2, from - 0.1, until, across - MARGIN / 2];
  let x = from + gap;

  const sideOf = (at: number) => (isMirrored ? across - at : at);

  const turned = <Own extends Patch>(own: Own) => ({
    ...own,
    x: sideOf(own.x),
  });

  for (const lot of small) {
    put(laid, lot, counter, isMirrored ? across - x - lot.w : x, z - 0.05);
    x += lot.w + gap;
    passes.push(x - gap / 2);
  }

  laid.streets.push({ passes: passes.map(sideOf), z: z + STRIP - 0.12 });

  return {
    board: board === null ? null : turned(board),
    scale: turned(scale),
    shelves: turned(shelves),
    slips: turned(slips),
  };
};

const standOf = (rack: Rack, tiers: Tiers, bring: Pose) =>
  ({
    bring,
    fetch: { x: rack.x + 0.3, y: 0, yaw: Math.PI, z: rack.z + 1.22 },
    slots: rackSlots(rack, tiers),
  }) satisfies Stand;

const RAMP = 1.7;

const roadHeight = ({ deep, road }: Heights, w: number, x: number) => {
  const off = Math.max(0, -x, x - w);

  return Math.max(deep, road - (off / RAMP) * (road - deep));
};

const groundOf =
  (
    heights: Heights,
    { d, w }: Pick<Ground, "d" | "w">,
    yards: readonly Yard[]
  ) =>
  (x: number, z: number) => {
    if (z > d + 0.02) {
      return roadHeight(heights, w, x);
    }

    let high = 0;

    for (const yard of yards) {
      const inside = Math.min(
        x - yard.x,
        yard.x + yard.w - x,
        yard.z + yard.d - z
      );

      if (inside > -0.2 && z > yard.z - 0.2) {
        high = Math.max(high, heights.floor * smooth(-0.2, 0.1, inside));
      }
    }

    return high;
  };

/** The machines of a scene, each with who is on it and what they need. */
export const machinesOf = ({ folks, rooms }: Scene) => {
  const by = Map.groupBy(folks, ({ machine }) => machine);

  return rooms.map((room, at) => {
    const own = by.get(room.name) ?? [];

    return {
      at,
      room,
      isIdle: own.length === 0,
      standing: standingOf(room, own),
    } satisfies Machine;
  });
};

const fresh = (site: Site, scene: Scene, view: number, before: Town | null) => {
  const { heights, isMirrored, tiers } = site;
  const machines = machinesOf(scene);
  const sizes = sizesFor(site, machines.length);

  const { draft, strip } = bestDraft(site, scene, machines, {
    view,
    rows: before?.rows ?? null,
  });

  const laid: Laid = {
    floor: heights.floor,
    lots: [],
    seats: new Map(),
    streets: [],
    yards: [],
  };

  const z = layRows(laid, draft, sizes);
  const w = draft.across;

  const parts = strips(laid, draft, strip, {
    isMirrored,
    z,
    counter: sizes.counter,
  });

  const d = z + STRIP;

  const road = {
    w,
    d: ROAD_WIDE,
    x: w / 2,
    z: d + ROAD_WIDE / 2,
  } satisfies Patch;

  const side = isMirrored ? -1 : 1;

  const bay = {
    d: 2,
    w: 3.4,
    x: isMirrored ? 3.2 : w - 3.2,
    z: road.z,
  } satisfies Patch;

  const { board, scale, shelves, slips } = parts;
  const { lots, seats, yards } = laid;
  const lanes = laid.streets.map((street) => street.z);

  const streets = [
    ...laid.streets,
    { passes: null, z: road.z },
  ] satisfies readonly Street[];

  const bring = { x: scale.x, y: 0, yaw: Math.PI, z: scale.z + 1.05 };

  const load = {
    x: bay.x - side * 2.1,
    y: heights.road,
    yaw: (side * Math.PI) / 2,
    z: bay.z - 0.1,
  };

  const ground = {
    bay,
    board,
    d,
    lanes,
    lots,
    road,
    scale,
    shelves,
    slips,
    w,
    rows: draft.rows.length,
  } satisfies Ground;

  return {
    seats,
    ...ground,
    door: {
      x: isMirrored ? w + 0.4 : -0.4,
      y: roadHeight(heights, w, -0.4),
      yaw: (side * Math.PI) / 2,
      z: road.z,
    },
    ground: groundOf(heights, ground, yards),
    hull: site.hullOf(ground),
    places: site.placesOf(ground),
    sights: site.sightsOf(ground),
    signs: site.signsOf(ground),
    stands: {
      board: board === null ? null : standOf(board, tiers.board, bring),
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": standOf(shelves, tiers.shelves, bring),
    },
    way: (from, to) => wayIn({ streets, yards }, from, to),
  } satisfies Town;
};

/** Whether everybody and everything of `scene` has its place in `town` as that is. */
export const isRoomFor = (scene: Scene, town: Town) => {
  const by = Map.groupBy(scene.folks, ({ machine }) => machine);

  const lies = (stop: "board" | "pull-request") =>
    scene.parcels.filter(({ at }) => at === stop).length <=
    (town.stands[stop]?.slots.length ?? 0);

  const isSame =
    scene.rooms.length === town.lots.length &&
    scene.hasBoard === (town.board !== null) &&
    lies("board") &&
    lies("pull-request");

  const byName = new Map(town.lots.map((lot) => [lot.room.name, lot]));

  return (
    isSame &&
    scene.rooms.every((room) => {
      const own = by.get(room.name) ?? [];

      return (
        byName.get(room.name)?.standing === standingOf(room, own) &&
        holds(town.seats.get(room.name), own)
      );
    })
  );
};

/**
 * Lays a town of `site` out so that it fills a view of `ratio`, wide over high, as well as it can. It
 * stays as it was `before` while everybody has a place in it, and close to that where they do not.
 */
export const planOf =
  (site: Site) => (scene: Scene, ratio: number, before: Town | null) =>
    before !== null && isRoomFor(scene, before)
      ? before
      : fresh(site, scene, ratio, before);
