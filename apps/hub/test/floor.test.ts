import { describe, expect, test } from "bun:test";

import {
  floorOf,
  HEAD,
  shelvesFor,
  PAD,
  SEAT,
  SHEET,
  TRUNK,
} from "@/lib/floor";
import type { Floor, FloorPiece, Room, Spot } from "@/lib/floor";
import { STATIONS } from "@/lib/stations";

import { seeded } from "../../../packages/cli/test/search/search";

const SEEDS = Array.from({ length: 400 }, (_, seed) => seed);

const APPS = [
  "t3",
  "t3",
  "t3",
  "herdr",
  "rex",
  "terminal",
  "warp",
  null,
] as const;

const WIDTHS = [242, 288, 358, 497, 563, 732, 900, 1400] as const;

type Random = ReturnType<typeof seeded>;

const pieceIn = (random: Random, machines: number, key: string) =>
  ({
    key,
    app: random.pick(APPS),
    at: random.pick([...STATIONS, "agent", "agent", "agent"]),
    machine: `edge-${random.int(machines)}`,
    rank: random.int(3),
  }) satisfies FloorPiece;

const fleetFor = (random: Random) => {
  const count = random.pick([1, 2, 2, 3, 4, 7, 12, 40]);

  return {
    machines: Array.from({ length: count }, (_, at) => `edge-${at}`),
    pieces: Array.from(
      { length: random.pick([0, 1, 5, 20, 60, 200]) },
      (_, at) => pieceIn(random, count, `piece-${at}`)
    ),
    width: random.pick(WIDTHS),
  };
};

type Fleet = Omit<ReturnType<typeof fleetFor>, "pieces"> & {
  readonly pieces: readonly FloorPiece[];
};

const drawn = (fleet: Fleet, before: Floor | null = null) =>
  floorOf({ ...fleet, before, hasBoard: true });

const byKey = ({ spots }: Floor) =>
  new Map(spots.map((spot) => [spot.key, spot]));

const isApart = (one: Spot, other: Spot) =>
  Math.abs(one.x - other.x) >= SHEET.w || Math.abs(one.y - other.y) >= SHEET.h;

const moreIn = ({ bench, rack, rooms }: Floor) => {
  const places = [...rooms, ...bench.stands, ...(rack === null ? [] : [rack])];

  return places.reduce((sum, { more }) => sum + more, 0);
};

const holds = (
  outer: { h: number; w: number; x: number; y: number },
  { x, y }: Spot
) =>
  x >= outer.x &&
  y >= outer.y &&
  x + SHEET.w <= outer.x + outer.w &&
  y + SHEET.h <= outer.y + outer.h;

interface Step {
  readonly after: Floor;
  readonly before: Floor;
  readonly key: string;
}

const changedIn = (
  pieces: readonly FloorPiece[],
  next: FloorPiece,
  isGone: boolean
) => {
  const at = pieces.findIndex(({ key }) => key === next.key);
  const own = pieces[at];

  if (own === undefined) {
    return [...pieces, next];
  }

  return pieces.toSpliced(
    at,
    1,
    ...(isGone ? [] : [{ ...next, app: own.app }])
  );
};

const stepsOf = (seed: number) => {
  const random = seeded(seed);
  const fleet: Fleet = fleetFor(random);
  const steps: Step[] = [];

  let { pieces } = fleet;
  let before = drawn(fleet);

  for (let step = 0; step < 12; step += 1) {
    const own = pieces[random.int(pieces.length + 1)];
    const key = own?.key ?? `piece-new-${step}`;
    const next = pieceIn(random, fleet.machines.length, key);

    pieces = changedIn(pieces, next, random.int(3) === 0);

    const after = drawn({ ...fleet, pieces }, before);

    steps.push({ after, before, key });
    before = after;
  }

  return steps;
};

const isSteady = ({ after, before }: Step) => {
  const heights = new Map(before.rooms.map(({ h, machine }) => [machine, h]));
  const most = shelvesFor(before.rooms.length);

  return (
    moreIn(before) + moreIn(after) === 0 &&
    before.rooms.every(({ shelves }) => shelves < most) &&
    after.rooms.every(({ h, machine }) => heights.get(machine) === h)
  );
};

const movedBeside = ({ after, before, key }: Step) => {
  const was = byKey(before);
  const rooms = new Set(after.rooms.map(({ machine }) => machine));

  return after.spots.filter((spot) => {
    const old = was.get(spot.key);

    return (
      spot.key !== key &&
      rooms.has(spot.place) &&
      (old?.x !== spot.x || old.y !== spot.y)
    );
  });
};

describe("the floor of any fleet", () => {
  test("draws each piece once, or counts it among those with no place", () => {
    for (const seed of SEEDS) {
      const fleet = fleetFor(seeded(seed));
      const floor = drawn(fleet);

      expect({
        seed,
        held: floor.spots.length + moreIn(floor),
        twice: floor.spots.length - byKey(floor).size,
      }).toEqual({ seed, held: fleet.pieces.length, twice: 0 });
    }
  });

  test("stands every piece inside the floor, and an agent inside its machine's room", () => {
    for (const seed of SEEDS) {
      const floor = drawn(fleetFor(seeded(seed)));
      const whole = { h: floor.h, w: floor.w, x: 0, y: 0 };
      const rooms = new Map(floor.rooms.map((room) => [room.machine, room]));

      const outside = floor.spots.filter(
        (spot) => !holds(rooms.get(spot.place) ?? whole, spot)
      );

      expect({ outside, seed }).toEqual({ seed, outside: [] });
    }
  });

  test("never lays one agent's sheet over another's", () => {
    for (const seed of SEEDS) {
      const { rooms, spots } = drawn(fleetFor(seeded(seed)));

      for (const { machine } of rooms) {
        const held = spots.filter(({ place }) => place === machine);

        const over = held.filter((one, at) =>
          held.slice(at + 1).some((other) => !isApart(one, other))
        );

        expect({ machine, over, seed }).toEqual({ machine, seed, over: [] });
      }
    }
  });

  test("keeps the rooms apart, each row on one ground, clear of the trunk and no taller than its shelves", () => {
    for (const seed of SEEDS) {
      const { rooms, w } = drawn(fleetFor(seeded(seed)));

      const over = rooms.filter((one, at) =>
        rooms
          .slice(at + 1)
          .some(
            (other) =>
              one.x < other.x + other.w &&
              other.x < one.x + one.w &&
              one.y < other.y + other.h &&
              other.y < one.y + one.h
          )
      );

      const isInPlace = ({ h, shelves, w: wide, x }: Room) =>
        x > TRUNK && x + wide <= w && h >= HEAD + shelves * SEAT.h;

      const isRoomy = ({ shelves, tables, w: wide }: Room) =>
        shelves <= shelvesFor(rooms.length) &&
        tables.every(
          ({ at, seats }) =>
            at + seats.length * SEAT.w <= Math.max(SEAT.w, wide - PAD * 2)
        );

      const wrong = rooms.filter((room) => !(isInPlace(room) && isRoomy(room)));

      const grounds = Map.groupBy(rooms, ({ aisle }) => aisle);

      const uneven = [...grounds.values()].filter(
        (row) => new Set(row.map(({ h, y }) => Math.round(y + h))).size > 1
      );

      expect({ over, seed, uneven, wrong }).toEqual({
        seed,
        over: [],
        uneven: [],
        wrong: [],
      });
    }
  });

  test("leaves out only those that rank last in a room that is too full", () => {
    for (const seed of SEEDS) {
      const fleet = fleetFor(seeded(seed));
      const spots = byKey(drawn(fleet));

      for (const machine of fleet.machines) {
        const own = fleet.pieces.filter(
          (piece) => piece.at === "agent" && piece.machine === machine
        );

        const shown = own.filter(({ key }) => spots.has(key));
        const hidden = own.filter(({ key }) => !spots.has(key));

        const last = Math.max(0, ...shown.map(({ rank }) => rank));
        const first = Math.min(...hidden.map(({ rank }) => rank));

        expect({ machine, seed, wrong: first < last }).toEqual({
          machine,
          seed,
          wrong: false,
        });
      }
    }
  });

  test("moves nothing else when a piece leaves, comes or goes to another station", () => {
    const steps = SEEDS.flatMap((seed) =>
      stepsOf(seed).map((step) => ({ ...step, seed }))
    );

    const steady = steps.filter(isSteady);

    const moved = steady.flatMap((step) =>
      movedBeside(step).map(({ key }) => ({ key, seed: step.seed }))
    );

    expect(moved).toEqual([]);
    expect(steady.length).toBeGreaterThan(1000);
  });

  test("hands back the very room that nothing changed in", () => {
    const fleet = fleetFor(seeded(5));
    const floor = drawn(fleet);
    const again = drawn(fleet, floor);

    expect(again.rooms.every((room, at) => room === floor.rooms[at])).toBe(
      true
    );
    expect(again.spots).toEqual(floor.spots);
  });

  test("has a rack for tasks only where a machine has a Board", () => {
    const fleet = fleetFor(seeded(1));

    expect(
      floorOf({ ...fleet, before: null, hasBoard: false }).rack
    ).toBeNull();
    expect(drawn(fleet).rack).not.toBeNull();
  });
});
