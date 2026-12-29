import { describe, expect, test } from "bun:test";

import {
  cutAt,
  flightMs,
  lengthOf,
  marksOf,
  middleOf,
  movedOn,
  wayBetween,
  wayFrom,
} from "@/lib/flight";
import type { Way } from "@/lib/flight";
import { floorOf, TRUNK } from "@/lib/floor";
import type { Floor, FloorPiece, Point, Spot } from "@/lib/floor";
import { STATIONS } from "@/lib/stations";

import { seeded } from "../../../packages/cli/test/search/search";

const SEEDS = Array.from({ length: 300 }, (_, seed) => seed);

const pieceAt = (over: Partial<FloorPiece> = {}) =>
  ({
    app: "t3",
    at: "agent",
    key: "one",
    machine: "edge-1",
    rank: 1,
    ...over,
  }) satisfies FloorPiece;

const MACHINES = ["edge-1", "edge-2", "edge-3"] as const;

const floorWith = (pieces: readonly FloorPiece[], before: Floor | null) =>
  floorOf({ before, pieces, hasBoard: true, machines: MACHINES, width: 732 });

const isAt = (one: Point | undefined, other: Point) =>
  one !== undefined && Math.hypot(one.x - other.x, one.y - other.y) < 0.6;

const reaches = (way: Way, from: Point, to: Point) =>
  isAt(way[0], from) && isAt(way.at(-1), to);

const spotIn = ({ spots }: Floor, key: string) => {
  const spot = spots.find((each) => each.key === key);

  if (spot === undefined) {
    throw new Error(`${key} has no place`);
  }

  return spot;
};

const movesOf = (seed: number) => {
  const random = seeded(seed);

  const pieces = Array.from({ length: 12 }, (_, index) =>
    pieceAt({
      at: random.pick(STATIONS),
      key: `piece-${index}`,
      machine: random.pick(MACHINES),
    })
  );

  const before = floorWith(pieces, null);

  const after = floorWith(
    pieces.map((piece) => ({ ...piece, at: random.pick(STATIONS) })),
    before
  );

  return { after, before, random };
};

describe("which pieces fly", () => {
  test("only those that stand at another station than they did", () => {
    const [stays, goes, comes] = ["stays", "goes", "comes"].map((key) =>
      pieceAt({ key })
    );

    if (stays === undefined || goes === undefined || comes === undefined) {
      throw new Error("three pieces were made");
    }

    const before = floorWith([stays, goes], null);

    const after = floorWith(
      [stays, { ...goes, at: "pull-request" }, comes],
      before
    );

    expect(
      movedOn(before.spots, after.spots).map(({ from, to }) => [
        to.key,
        from.place,
        to.place,
      ])
    ).toEqual([["goes", "edge-1", "pull-request"]]);
    expect(movedOn([], after.spots)).toEqual([]);
    expect(movedOn(before.spots, before.spots)).toEqual([]);
  });
});

describe("the way of a piece", () => {
  test("starts where the piece was, ends where it is now, and runs down the trunk inside a tube", () => {
    for (const seed of SEEDS) {
      const { after, before } = movesOf(seed);

      for (const { from, to } of movedOn(before.spots, after.spots)) {
        const way = wayBetween(after, from, to);
        const isShort = way.length === 2;

        const outside = way.filter(
          (turn) => Math.abs(turn.x - TRUNK) < 0.5 && !turn.isInside
        );

        expect({
          outside,
          seed,
          ends: reaches(way, middleOf(from), middleOf(to)),
          trunk: isShort || way.some(({ x }) => Math.abs(x - TRUNK) < 0.5),
        }).toEqual({ seed, ends: true, outside: [], trunk: true });
      }
    }
  });

  test("takes 800 ms at most, however far it is", () => {
    const far = floorOf({
      before: null,
      hasBoard: true,
      machines: Array.from({ length: 40 }, (_, at) => `edge-${at}`),
      pieces: [pieceAt({ at: "board" }), pieceAt({ at: "merged", key: "two" })],
      width: 732,
    });

    const way = wayBetween(far, spotIn(far, "one"), spotIn(far, "two"));

    expect(lengthOf(way)).toBeGreaterThan(1500);
    expect(flightMs(way)).toBe(800);
    expect(flightMs([])).toBe(420);
  });

  test("goes on from where the piece is right then when it is called elsewhere, never through a jump", () => {
    for (const seed of SEEDS) {
      const { after, before, random } = movesOf(seed);

      for (const { from, to } of movedOn(before.spots, after.spots)) {
        const way = wayBetween(after, from, to);
        const part = random.int(101) / 100;
        const [here] = cutAt(way, part).ahead;
        const next = random.pick([from, to, ...after.spots]);
        const on = wayFrom(after, way, part, next);

        expect({
          part,
          seed,
          ends: here !== undefined && reaches(on, here, middleOf(next)),
        }).toEqual({ part, seed, ends: true });
      }
    }
  });

  test("turns straight back when a piece is called back before it reached the trunk", () => {
    const at = [pieceAt()];
    const before = floorWith(at, null);
    const after = floorWith([pieceAt({ at: "merged" })], before);
    const from = spotIn(before, "one");
    const way = wayBetween(after, from, spotIn(after, "one"));
    const gone = 0.05;
    const back = wayFrom(after, way, gone, from);

    expect(lengthOf(back)).toBeCloseTo(lengthOf(way) * gone, 0);
  });
});

describe("the marks of a flight", () => {
  test("go forward in time from the start to the end, with no step longer than the way", () => {
    for (const seed of SEEDS) {
      const { after, before } = movesOf(seed);

      for (const { from, to } of movedOn(before.spots, after.spots)) {
        const marks = marksOf(wayBetween(after, from, to));
        const times = marks.map(({ at }) => at);

        expect({
          seed,
          first: times[0],
          last: Math.round((times.at(-1) ?? 0) * 1000),
          sorted: times.every((at, index) => at >= (times[index - 1] ?? 0)),
          wrong: marks.filter(
            ({ at, x, y }) =>
              ![at, x, y].every(Number.isFinite) || at < 0 || at > 1
          ),
        }).toEqual({ seed, first: 0, last: 1000, sorted: true, wrong: [] });
      }
    }
  });

  test("hold up for a piece that goes nowhere", () => {
    const here: Spot = { key: "one", place: "edge-1", x: 40, y: 40 };
    const turn = { isInside: false, ...middleOf(here) };

    expect(marksOf([turn, turn]).map(({ at }) => at)).toEqual([0, 1]);
  });
});
