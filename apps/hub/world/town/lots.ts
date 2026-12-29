import type { AgentStatus } from "@/lib/agents";
import type { Folk, Room } from "@/world/engine/types";

/** How far apart people stand at a bench, on the mat and in front, and how deep each row is. */
export const SEAT = 1.12;
export const REST = 0.86;
export const BENCH_ROW = 1.72;
const FRONT_ROW = 1.3;

/** How far the benches keep from the sides of a stall, which leaves an aisle on each. */
export const EDGE = 0.5;

const APART = 0.22;
const SILL = 0.3;
const MAT_EDGE = 0.3;
const LEAST = { fronts: 1, rests: 2 };
const COLUMNS = { least: 3, most: 24 };
const SMALL = { d: 2.35, w: 2.85 };

/** What a machine needs of its stall. */
export interface Need {
  readonly fronts: number;
  /** How many seats each app needs at its bench. Who is up in front has its own seat to go back to. */
  readonly hosts: readonly (readonly [string | null, number])[];
  readonly rests: number;
}

const isUp = (status: AgentStatus) =>
  status === "blocked" || status === "failed";

export const needOf = (folks: readonly Folk[]) => {
  const hosts = new Map<string | null, number>();
  let fronts = 0;
  let rests = 0;

  for (const { host, status } of folks) {
    if (status === "idle") {
      rests += 1;
    } else {
      hosts.set(host, (hosts.get(host) ?? 0) + 1);
      fronts += Number(isUp(status));
    }
  }

  return {
    fronts,
    rests,
    hosts: hosts.size === 0 ? [[null, 2] as const] : [...hosts],
  } satisfies Need;
};

/** A bench in its stall: how far from the left its middle is, and which row it is in. */
export interface BenchIn {
  readonly host: string | null;
  readonly row: number;
  readonly seats: number;
  readonly x: number;
}

/** How a stall is divided. The benches come first, then one zone where the mat is left and who needs you right. */
export interface Stall {
  readonly benches: readonly BenchIn[];
  readonly d: number;
  readonly fronts: number;
  readonly rests: number;
  readonly rows: number;
  readonly w: number;
  /** How many rows the zone in front has. */
  readonly zone: number;
}

const piecesOf = ({ hosts }: Need, most: number) =>
  hosts
    .flatMap(([host, count]) =>
      Array.from({ length: Math.ceil(count / most) }, (_, index) => ({
        host,
        seats: Math.min(most, count - index * most),
      }))
    )
    .toSorted((one, other) => other.seats - one.seats);

const benchesIn = (need: Need, w: number) => {
  const inner = w - EDGE * 2;

  const rows: {
    list: { host: string | null; seats: number }[];
    used: number;
  }[] = [];

  for (const piece of piecesOf(
    need,
    Math.max(1, Math.floor(inner / SEAT + 0.01))
  )) {
    const wide = piece.seats * SEAT;
    const row = rows.find(({ used }) => used + APART + wide <= inner + 0.01);

    if (row === undefined) {
      rows.push({ list: [piece], used: wide });
    } else {
      row.list.push(piece);
      row.used += APART + wide;
    }
  }

  return rows.flatMap(({ list, used }, row) => {
    const between = (inner - used) / (list.length + 1);
    let x = EDGE + between;

    return list.map(({ host, seats }) => {
      const wide = seats * SEAT;
      const bench = { host, row, seats, x: x + wide / 2 } satisfies BenchIn;

      x += wide + APART + between;

      return bench;
    });
  });
};

const zoneIn = ({ fronts, rests }: Need, inner: number) => {
  const wanted = {
    fronts: Math.max(LEAST.fronts, fronts),
    rests: Math.max(LEAST.rests, rests),
  };

  let rows = 1;

  const wide = () =>
    Math.ceil(wanted.fronts / rows) * SEAT +
    Math.ceil(wanted.rests / rows) * REST +
    MAT_EDGE;

  while (wide() > inner + 0.01 && rows < wanted.fronts + wanted.rests) {
    rows += 1;
  }

  return {
    fronts: Math.ceil(wanted.fronts / rows),
    rests: Math.ceil(wanted.rests / rows),
    zone: rows,
  };
};

/** How deep a stall is with so many rows of benches, and of places in front of them. */
export const deepOf = (rows: number, zone: number, counter: number) =>
  counter + rows * BENCH_ROW + zone * FRONT_ROW + SILL;

/** The stall for `need` that is `w` wide, with `counter` of depth behind its first bench. */
export const stallOf = (need: Need, w: number, counter: number) => {
  const benches = benchesIn(need, w);
  const zone = zoneIn(need, w - EDGE * 2);
  const rows = 1 + Math.max(0, ...benches.map(({ row }) => row));

  return {
    benches,
    d: deepOf(rows, zone.zone, counter),
    rows,
    w,
    ...zone,
  } satisfies Stall;
};

/** The stall for `need` whose width over its depth is nearest to `ratio`, and that wastes no room. */
export const bestStall = (need: Need, ratio: number, counter: number) => {
  let best = stallOf(need, COLUMNS.least * SEAT + EDGE * 2, counter);
  let least = Number.POSITIVE_INFINITY;

  for (let columns = COLUMNS.least; columns <= COLUMNS.most; columns += 1) {
    const stall = stallOf(need, columns * SEAT + EDGE * 2, counter);

    const cost =
      Math.abs(Math.log(stall.w / stall.d / ratio)) + (stall.w * stall.d) / 160;

    if (cost < least) {
      best = stall;
      least = cost;
    }
  }

  return best;
};

/** A lot that nobody works on: shut up for the night, or bare. */
export const SMALL_LOT = SMALL;

/** What stands on the lot of a machine. An agent on it is proof enough that it is open. */
export const standingOf = ({ kind }: Room, folks: readonly Folk[]) =>
  folks.length > 0 ? "open" : kind;

/** Where the zone in front has its rows, from the first bench on. */
export const frontRow = (row: number) => row * FRONT_ROW + 0.62;
