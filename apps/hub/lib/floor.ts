import { chosenFor, seated, seatIn, SEAT_W } from "@/lib/seats";
import type { Place, SetTable } from "@/lib/seats";
import type { Station } from "@/lib/stations";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The sheet a piece of work is drawn as. */
export const SHEET = { h: 18, w: 26 };

/** The place of one agent at a table, with its sheet in front of it. */
export const SEAT = { h: 60, w: SEAT_W };

/** Where the sheet lies in a seat, and how far under it the table's top is. */
export const SHEET_AT = { x: 9, y: 18 };
export const TABLE_TOP = 37;

/** The middle of the tube every other one joins. */
export const TRUNK = 14;

export const HEAD = 34;
const FOOT = 7;
const MORE = 20;
const LEFT = 30;
const RIGHT = 16;
export const PAD = 10;
const PORT = 22;
const AISLE = 20;
const NEXT_ROW = 42;
const TOP = 16;
const RACK_Y = 66;
const UNDER_RACK = 26;
const RACK_LEAST = 176;
const RACK_STEP = 34;
const BENCH_DROP = 58;
const BENCH_FOOT = 40;
const BENCH_STEP = 38;
const BENCH_LEAST = 62;
const INSET = 10;
const TIGHTEST = 12;
const MORE_WORDS = 64;

const FEW_ROOMS = 2;

/** The most shelves in a room. The agents that do not fit on them are counted in words. */
export const shelvesFor = (rooms: number) => (rooms <= FEW_ROOMS ? 6 : 4);

/** A piece of work as the floor needs it: where it stands, and how much it wants to be seen. */
export interface FloorPiece {
  /** The app its agent runs in, or null where nothing says. */
  readonly app: string | null;
  readonly at: Station;
  readonly key: string;
  readonly machine: string;
  /** Who gets a place first in a room with too few: 0 before 1. */
  readonly rank: number;
}

/** Where a piece stands: its top left corner, and the machine's room or the station it is in. */
export interface Spot extends Point {
  readonly key: string;
  readonly place: string;
}

export interface Room extends Point {
  /** How far down the tube under its row of rooms is. */
  readonly aisle: number;
  readonly h: number;
  readonly machine: string;
  /** How many of its agents have no place in it. */
  readonly more: number;
  /** How many columns of rooms it is wide. */
  readonly span: number;
  /** Where its own tube comes out. */
  readonly port: number;
  /** How many shelves its tables stand on, the first `HEAD` under its top. */
  readonly shelves: number;
  /** Its tables, from `PAD` inside its left side. */
  readonly tables: readonly SetTable[];
  readonly w: number;
}

/** A station outside the rooms. */
export interface Stand extends Point {
  /** Where what stands on it ends. */
  readonly end: number;
  readonly id: Station;
  readonly more: number;
  readonly seats: readonly Place[];
  readonly w: number;
}

/** All of the floor that stays where it is while the work moves. */
export interface Ground {
  readonly aisles: readonly { readonly to: number; readonly y: number }[];
  readonly bench: Point & {
    readonly stands: readonly Stand[];
    readonly w: number;
  };
  readonly grounds: readonly number[];
  readonly h: number;
  readonly rack: Stand | null;
  readonly rooms: readonly Room[];
  readonly w: number;
}

export interface Floor extends Ground {
  readonly spots: readonly Spot[];
}

const columnsFor = (width: number, rooms: number) => {
  if (width < 520) {
    return rooms > 4 && width >= 340 ? 2 : 1;
  }

  if (rooms <= 4) {
    return Math.min(2, Math.max(1, rooms));
  }

  return width < 700 ? 3 : 4;
};

const sum = (numbers: readonly number[]) => {
  let total = 0;

  for (const number of numbers) {
    total += number;
  }

  return total;
};

const byOrder = (keys: readonly string[]) => {
  const order = new Map(keys.map((key, index) => [key, index]));

  return (key: string) => order.get(key) ?? 0;
};

interface PileSize {
  readonly step: number;
  readonly w: number;
}

const pileOf = (
  keys: readonly string[],
  before: readonly Place[],
  { step, w }: PileSize
) => {
  const mostIn = (width: number) =>
    Math.max(1, Math.floor((width - SHEET.w) / TIGHTEST) + 1);

  const width = keys.length > mostIn(w) ? w - MORE_WORDS : w;
  const most = mostIn(width);

  const chosen = chosenFor(keys, most, {
    had: new Set(before),
    rankOf: byOrder(keys),
  });

  const kept = seated(before, chosen);
  const seats = kept.length > most ? seated([], chosen) : kept;

  return {
    seats,
    more: keys.length - chosen.length,
    step:
      [step, step / 2].find(
        (each) => each * (seats.length - 1) + SHEET.w <= width
      ) ?? TIGHTEST,
  };
};

interface Grid {
  readonly columns: number;
  readonly gap: number;
  readonly roomW: number;
  readonly shelves: number;
}

const widthOf = (span: number, { gap, roomW }: Grid) =>
  span * roomW + (span - 1) * gap;

const spanFor = (guests: number, grid: Grid) => {
  const seatsAt = (span: number) =>
    grid.shelves * Math.floor((widthOf(span, grid) - PAD * 2) / SEAT.w);

  let span = 1;

  while (span < grid.columns && seatsAt(span) < guests) {
    span += 1;
  }

  return span;
};

interface Berth {
  readonly machine: string;
  readonly span: number;
}

const rowsOf = (berths: readonly Berth[], columns: number) => {
  const rows: Berth[][] = [];
  let left = 0;

  for (const berth of berths) {
    if (berth.span > left) {
      rows.push([]);
      left = columns;
    }

    rows.at(-1)?.push(berth);
    left -= berth.span;
  }

  return rows.map((row, index) => {
    const spare = columns - sum(row.map(({ span }) => span));
    const widest = Math.max(...row.map(({ span }) => span));
    const busiest = row.find(({ span }) => span === widest);

    return index === rows.length - 1
      ? row
      : row.map((berth) =>
          berth === busiest ? { ...berth, span: berth.span + spare } : berth
        );
  });
};

interface FloorInput {
  /** The floor as it was drawn last, whose places everything keeps, or null for a new one. */
  readonly before: Floor | null;
  /** Whether a machine has a Board, so that there is a place for its tasks. */
  readonly hasBoard: boolean;
  /** The machines that get a room, in their order. */
  readonly machines: readonly string[];
  readonly pieces: readonly FloorPiece[];
  readonly width: number;
}

const rackOf = (
  keys: readonly string[],
  before: readonly Place[],
  full: number
) => {
  const { more, seats, step } = pileOf(keys, before, {
    step: RACK_STEP,
    w: full - 24,
  });

  const end = LEFT + 24 + seats.length * step;

  return {
    step,
    stand: {
      end,
      more,
      seats,
      id: "board",
      w: Math.min(full, Math.max(RACK_LEAST, end + 4 - LEFT)),
      x: LEFT,
      y: RACK_Y,
    } satisfies Stand,
  };
};

const spotsOn = (
  { id, seats, x, y }: Stand,
  { inset, lift, step }: Readonly<Record<"inset" | "lift" | "step", number>>
) =>
  seats.flatMap((key, index) =>
    key === null
      ? []
      : [
          {
            key,
            place: id,
            x: x + inset + index * step,
            y: y - SHEET.h - lift,
          } satisfies Spot,
        ]
  );

const spotsIn = ({ machine, tables, x, y }: Room) =>
  tables.flatMap(({ at, seats, shelf }) =>
    seats.flatMap((key, index) =>
      key === null
        ? []
        : [
            {
              key,
              place: machine,
              x: x + PAD + at + index * SEAT.w + SHEET_AT.x,
              y: y + HEAD + shelf * SEAT.h + SHEET_AT.y,
            } satisfies Spot,
          ]
    )
  );

const isSame = (one: Room | undefined, other: Room) =>
  JSON.stringify(one) === JSON.stringify(other);

const BENCH = [
  { id: "pull-request", lift: 16 },
  { id: "merged", lift: 4 },
] as const satisfies readonly { id: Station; lift: number }[];

/**
 * Where everything on the factory floor stands, for any fleet and any width, in pixels of its own: a
 * rack for the tasks on a Board, a room for each machine with a table for each app, and a bench for
 * what is in a pull request or merged. The tubes between them run down the left and under each row
 * of rooms. Whatever stood on the floor `before` keeps its place while the floor is as wide.
 */
export const floorOf = ({
  before,
  hasBoard,
  machines,
  pieces,
  width,
}: FloorInput) => {
  const last = before?.w === width ? before : null;
  const lastRooms = new Map(last?.rooms.map((room) => [room.machine, room]));
  const full = width - LEFT - RIGHT;

  const keysAt = (station: Station) =>
    pieces.flatMap(({ at, key }) => (at === station ? [key] : []));

  const rack = hasBoard
    ? rackOf(keysAt("board"), last?.rack?.seats ?? [], full)
    : null;

  const columns = columnsFor(width, machines.length);
  const gap = columns > 2 ? 12 : 16;

  const grid = {
    columns,
    gap,
    roomW: (full - gap * (columns - 1)) / columns,
    shelves: shelvesFor(machines.length),
  } satisfies Grid;

  const guests = Map.groupBy(
    pieces.filter(({ at }) => at === "agent"),
    ({ machine }) => machine
  );

  const rooms: Room[] = [];
  const aisles: { to: number; y: number }[] = [];
  const grounds: number[] = [];
  let top = rack === null ? TOP : RACK_Y + UNDER_RACK;

  const isSameHouse =
    lastRooms.size === machines.length &&
    machines.every((machine) => lastRooms.has(machine));

  const berths = machines.map((machine) => ({
    machine,
    span:
      (isSameHouse ? lastRooms.get(machine)?.span : undefined) ??
      spanFor(guests.get(machine)?.length ?? 0, grid),
  }));

  for (const places of rowsOf(berths, columns)) {
    const row = places.map(({ machine, span }) => {
      const w = widthOf(span, grid);
      const was = lastRooms.get(machine);

      const { more, tables } = seatIn(
        was?.w === w ? was.tables : [],
        guests.get(machine) ?? [],
        { inner: w - PAD * 2, shelves: grid.shelves }
      );

      const shelves = (tables.at(-1)?.shelf ?? 0) + 1;

      return {
        machine,
        more,
        shelves,
        span,
        tables,
        w,
        h: HEAD + shelves * SEAT.h + FOOT + (more > 0 ? MORE : 0),
      };
    });

    const ground = top + Math.max(...row.map(({ h }) => h));
    const aisle = ground + AISLE;

    let x = LEFT;

    rooms.push(
      ...row.map((each) => {
        const left = x;

        x += each.w + gap;

        const room = {
          ...each,
          aisle,
          port: left + PORT,
          x: left,
          y: ground - each.h,
        } satisfies Room;

        const was = lastRooms.get(room.machine);

        return was !== undefined && isSame(was, room) ? was : room;
      })
    );

    grounds.push(ground + 5);
    aisles.push({
      to: rooms.at(-1)?.port ?? LEFT,
      y: aisle,
    });
    top = ground + NEXT_ROW;
  }

  const benchY = top + BENCH_DROP;
  const cell = full / BENCH.length;

  const stands = BENCH.map(({ id, lift }, index) => {
    const x = LEFT + index * cell;

    const { more, seats, step } = pileOf(
      keysAt(id),
      last?.bench.stands[index]?.seats ?? [],
      { step: BENCH_STEP, w: cell - 24 }
    );

    const stand = {
      id,
      more,
      seats,
      x,
      end: Math.max(
        x + BENCH_LEAST,
        x + INSET + Math.max(0, seats.length - 1) * step + SHEET.w + 8
      ),
      w: cell,
      y: benchY,
    } satisfies Stand;

    return { spots: spotsOn(stand, { inset: INSET, lift, step }), stand };
  });

  return {
    aisles,
    grounds,
    rooms,
    bench: {
      stands: stands.map(({ stand }) => stand),
      w: full,
      x: LEFT,
      y: benchY,
    },
    h: benchY + BENCH_FOOT,
    rack: rack?.stand ?? null,
    spots: [
      ...(rack === null
        ? []
        : spotsOn(rack.stand, { inset: 16, lift: 1, step: rack.step })),
      ...rooms.flatMap(spotsIn),
      ...stands.flatMap(({ spots }) => spots),
    ],
    w: width,
  } satisfies Floor;
};

/** How an account's room is drawn beside a room's name, in the floor's own pixels. */
export const TANK = { h: 14, pitch: 7, w: 4.5 };
const NAME_ROOM = 116;

/** How many accounts a room `width` wide has a place for beside its name. */
export const tanksIn = (width: number) =>
  Math.floor((width - NAME_ROOM) / TANK.pitch);

/** How much of a room's width its accounts take from its name, in the floor's own pixels. */
export const tanksWide = (width: number, count: number) =>
  Math.min(count, tanksIn(width)) * TANK.pitch + 14;
