import { SHEET, TRUNK } from "@/lib/floor";
import type { Floor, Point, Spot } from "@/lib/floor";

/** A corner of a way, and whether the way is inside a tube there. */
interface Turn extends Point {
  readonly isInside: boolean;
}

/** The way of a piece between two stations: out of the one, along the tubes, and into the other. */
export type Way = readonly Turn[];

const far = (one: Point, other: Point) =>
  Math.hypot(one.x - other.x, one.y - other.y);

const isAt = (one: Point, other: Point) => far(one, other) < 0.5;

/** How long a way is. */
export const lengthOf = (way: readonly Point[]) => {
  let length = 0;

  for (const [index, point] of way.entries()) {
    length += far(way[index - 1] ?? point, point);
  }

  return length;
};

/** The middle of the sheet that lies at `spot`. */
export const middleOf = ({ x, y }: Point) => ({
  x: x + SHEET.w / 2,
  y: y + SHEET.h / 2,
});

const RACK_MOUTH = 10;

const toTrunk = (floor: Floor, spot: Spot) => {
  const { x, y } = middleOf(spot);
  const from: Turn = { isInside: false, x, y };
  const room = floor.rooms.find(({ machine }) => machine === spot.place);

  if (room !== undefined) {
    const { aisle, port } = room;

    return [
      from,
      { isInside: false, x: port, y },
      { isInside: true, x: port, y: room.y + room.h },
      { isInside: true, x: port, y: aisle },
      { isInside: true, x: TRUNK, y: aisle },
    ] satisfies Way;
  }

  const isRack = floor.rack !== null && spot.place === floor.rack.id;

  const mouth = isRack
    ? floor.rack.y - RACK_MOUTH
    : floor.bench.y - SHEET.h / 2 - 1;

  return [
    from,
    { isInside: true, x: floor.bench.x, y: mouth },
    { isInside: true, x: TRUNK, y: mouth },
  ] satisfies Way;
};

const turnsBack = (before: Point, at: Point, after: Point) => {
  const cross =
    (at.x - before.x) * (after.y - at.y) - (at.y - before.y) * (after.x - at.x);

  const dot =
    (at.x - before.x) * (after.x - at.x) + (at.y - before.y) * (after.y - at.y);

  return Math.abs(cross) < 0.01 && dot < 0;
};

const sharedBy = (out: Way, back: Way) => {
  let shared = 1;

  for (;;) {
    const one = out.at(-shared - 1);
    const other = back.at(-shared - 1);

    if (one === undefined || other === undefined || !isAt(one, other)) {
      return shared - 1;
    }

    shared += 1;
  }
};

const joined = (out: Way, back: Way) => {
  const shared = sharedBy(out, back);

  const way = [
    ...out.slice(0, out.length - shared),
    ...back.slice(0, back.length - shared).toReversed(),
  ].filter((turn, index, all) => {
    const before = all[index - 1];

    return before === undefined || !isAt(before, turn);
  });

  return way.filter((turn, index) => {
    const before = way[index - 1];
    const after = way[index + 1];

    return (
      before === undefined ||
      after === undefined ||
      !turnsBack(before, turn, after)
    );
  });
};

const isOnBench = (floor: Floor, { place }: Spot) =>
  floor.bench.stands.some(({ id }) => id === place);

/**
 * The way a piece takes from one spot on the floor to another. Two tubes that meet before the trunk
 * are left where they meet, so no part of a way is flown twice.
 */
export const wayBetween = (floor: Floor, from: Spot, to: Spot) =>
  isOnBench(floor, from) && isOnBench(floor, to)
    ? [from, to].map((spot) => ({ isInside: false, ...middleOf(spot) }))
    : joined(toTrunk(floor, from), toTrunk(floor, to));

const between = (one: Turn, other: Turn, part: number) =>
  ({
    isInside: one.isInside && other.isInside,
    x: one.x + (other.x - one.x) * part,
    y: one.y + (other.y - one.y) * part,
  }) satisfies Turn;

/** Cuts a way at `part` of its length, from 0 to 1, into what is behind and what is ahead. */
export const cutAt = (way: Way, part: number) => {
  let left = lengthOf(way) * Math.min(1, Math.max(0, part));

  for (const [index, turn] of way.entries()) {
    const next = way[index + 1];

    if (next === undefined) {
      return { ahead: [turn], behind: way };
    }

    const step = far(turn, next);

    if (left <= step) {
      const here = between(turn, next, step === 0 ? 0 : left / step);

      return {
        ahead: [here, ...way.slice(index + 1)],
        behind: [...way.slice(0, index + 1), here],
      };
    }

    left -= step;
  }

  return { ahead: way, behind: [] };
};

const isOnTrunk = ({ x }: Point) => Math.abs(x - TRUNK) < 0.5;

/**
 * The way of a piece that is called elsewhere at `part` of its way, from where it is right then. It
 * turns back or goes on, whichever leads to the trunk, and from there to its new spot.
 */
export const wayFrom = (floor: Floor, way: Way, part: number, to: Spot) => {
  const { ahead, behind } = cutAt(way, part);
  const back = toTrunk(floor, to);
  const [here] = ahead;

  if (here === undefined) {
    return back.toReversed();
  }

  const reach = (turns: Way) => {
    const at = turns.findIndex(isOnTrunk);

    return at === -1 ? null : turns.slice(0, at + 1);
  };

  const ways = [reach(ahead), reach(behind.toReversed())].filter(
    (each) => each !== null
  );

  const [out] = ways.toSorted((one, other) => lengthOf(one) - lengthOf(other));

  return out === undefined
    ? [here, { isInside: false, ...middleOf(to) }]
    : joined(out, back);
};

const LONGEST_MS = 800;
const SHORTEST_MS = 420;
const MS_PER_PIXEL = 1.15;

/** How long a flight takes: longer for a longer way, and never more than 800 ms. */
export const flightMs = (way: Way) =>
  Math.round(
    Math.min(LONGEST_MS, Math.max(SHORTEST_MS, lengthOf(way) * MS_PER_PIXEL))
  );

const SAME_SITTING_MS = 60_000;

/**
 * Whether a report comes so long after the one before it that nobody saw that, so that what changed
 * between them is drawn as it is now and nothing flies.
 */
export const isLongAfter = (before: string, now: string) =>
  Date.parse(now) - Date.parse(before) > SAME_SITTING_MS;

/** The most pieces that fly at the same time. When more change at once, none does. */
export const MOST_FLIGHTS = 4;

/**
 * The spots that a piece flies to between two floors, each with where it was: those of a piece that
 * stands at another station now. A piece that is new, or that only stands elsewhere at the same
 * station, is not among them.
 */
export const movedOn = <Stood extends Pick<Spot, "key" | "place">>(
  before: readonly Stood[],
  now: readonly Stood[]
) => {
  const was = new Map(before.map((spot) => [spot.key, spot]));

  return now.flatMap((to) => {
    const from = was.get(to.key);

    return from === undefined || from.place === to.place ? [] : [{ from, to }];
  });
};

const CORNER = 8;
const CORNER_PARTS = [0, 0.25, 0.5, 0.75, 1];

/** A point of a flight: how far along it is, from 0 to 1, and how its capsule lies, in degrees. */
export interface Mark extends Point {
  readonly at: number;
  readonly isInside: boolean;
  readonly turn: number;
}

const lies = (one: Point, other: Point) =>
  Math.abs(one.x - other.x) >= Math.abs(one.y - other.y) ? 0 : 90;

const bendOf = (part: number, start: number, at: number, end: number) =>
  (1 - part) ** 2 * start + 2 * part * (1 - part) * at + part ** 2 * end;

const cornerOf = (before: Turn, turn: Turn, after: Turn) => {
  const from = lies(before, turn);
  const to = lies(turn, after);
  const reach = Math.min(CORNER, far(before, turn) / 2, far(turn, after) / 2);
  const start = between(turn, before, reach / far(before, turn));
  const end = between(turn, after, reach / far(turn, after));

  return CORNER_PARTS.map((part) => ({
    isInside: part < 0.5 ? before.isInside : after.isInside,
    turn: from + (to - from) * part,
    x: bendOf(part, start.x, turn.x, end.x),
    y: bendOf(part, start.y, turn.y, end.y),
  }));
};

/** The points a flight goes through, with its corners rounded. */
export const marksOf = (way: Way) => {
  const points = way.flatMap((turn, index) => {
    const before = way[index - 1];
    const after = way[index + 1];

    return before === undefined || after === undefined
      ? [{ ...turn, turn: lies(turn, before ?? after ?? turn) }]
      : cornerOf(before, turn, after);
  });

  const whole = lengthOf(points);
  let gone = 0;

  return points.map((point, index) => {
    gone += far(points[index - 1] ?? point, point);

    return {
      ...point,
      at: whole === 0 ? Math.min(1, index) : Math.min(1, gone / whole),
    } satisfies Mark;
  });
};
