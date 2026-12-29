/** A place at a table or a station: the key of what stands there, or null for one that is empty. */
export type Place = string | null;

/**
 * Gives each of `keys` a place that it keeps for as long as it is there. One that leaves opens a gap,
 * and the next one that comes takes the first gap, so nothing else ever moves up.
 */
export const seated = (before: readonly Place[], keys: readonly string[]) => {
  const here = new Set(keys);
  const had = new Set(before);
  const fresh = keys.filter((key) => !had.has(key));

  const kept = before.map((key) =>
    key !== null && here.has(key) ? key : (fresh.shift() ?? null)
  );

  return (keys.length === 0 ? [] : [...kept, ...fresh]) satisfies Place[];
};

interface Choice {
  /** Who has a place now. */
  readonly had: ReadonlySet<Place>;
  readonly rankOf: (key: string) => number;
}

/**
 * The `most` of `keys` that get a place where there is not one for each. `rankOf` says who comes
 * first, and of those that rank the same, who has a place already keeps it.
 */
export const chosenFor = (
  keys: readonly string[],
  most: number,
  { had, rankOf }: Choice
) => {
  if (keys.length <= most) {
    return keys;
  }

  const chosen = new Set(
    keys
      .toSorted(
        (one, other) =>
          rankOf(one) - rankOf(other) ||
          Number(had.has(other)) - Number(had.has(one))
      )
      .slice(0, most)
  );

  return keys.filter((key) => chosen.has(key));
};

/** The width of one seat, and the gap between two tables on a shelf. */
export const SEAT_W = 47;
const TABLE_GAP = 10;

/** One app's table, with who sits at it. It never moves while the room is as wide. */
export interface SetTable {
  readonly app: string | null;
  /** How far from the room's left side it starts. */
  readonly at: number;
  readonly seats: readonly Place[];
  readonly shelf: number;
}

/** Someone who needs a seat, at a table of the app they are in. */
export interface Guest {
  readonly app: string | null;
  readonly key: string;
  readonly rank: number;
}

const APPS = [
  "t3",
  "rex",
  "herdr",
  "orca",
  "tmux",
  "zellij",
  "screen",
  "cursor",
  "vscode",
  "zed",
  "terminal",
];

const appOrder = (app: string | null) => {
  if (app === null) {
    return APPS.length + 1;
  }

  const at = APPS.indexOf(app);

  return at === -1 ? APPS.length : at;
};

const endOf = ({ at, seats }: SetTable) => at + seats.length * SEAT_W;

interface Party {
  readonly app: string | null;
  readonly keys: readonly string[];
}

const joining = (
  last: SetTable | undefined,
  { app, keys }: Party,
  inner: number
) => {
  const fits = Math.max(1, Math.floor(inner / SEAT_W));

  if (last === undefined) {
    return { at: 0, count: fits, isTheirs: false, shelf: 0 };
  }

  const isTheirs = last.app === app;
  const at = isTheirs ? endOf(last) : endOf(last) + TABLE_GAP;
  const free = Math.max(0, Math.floor((inner - at) / SEAT_W));
  const isHere = free > 0 && (isTheirs || free >= Math.min(keys.length, fits));

  return isHere
    ? { at, isTheirs, count: free, shelf: last.shelf }
    : { at: 0, count: fits, isTheirs: false, shelf: last.shelf + 1 };
};

const withParty = (
  before: readonly SetTable[],
  { app, keys }: Party,
  inner: number
) => {
  const tables = [...before];
  let left = keys;

  while (left.length > 0) {
    const last = tables.at(-1);

    const { at, count, isTheirs, shelf } = joining(
      last,
      { app, keys: left },
      inner
    );

    const seats = left.slice(0, count);

    if (isTheirs && last !== undefined) {
      tables[tables.length - 1] = { ...last, seats: [...last.seats, ...seats] };
    } else {
      tables.push({ app, at, seats, shelf });
    }

    left = left.slice(count);
  }

  return tables;
};

const setFor = (
  before: readonly SetTable[],
  guests: readonly Guest[],
  inner: number
) => {
  const here = new Set(guests.map(({ key }) => key));
  const had = new Set(before.flatMap(({ seats }) => seats));

  const waiting = Map.groupBy(
    guests.filter(({ key }) => !had.has(key)),
    ({ app }) => app
  );

  let tables: readonly SetTable[] = before.map((table) => ({
    ...table,
    seats: table.seats.map((key) =>
      key !== null && here.has(key)
        ? key
        : (waiting.get(table.app)?.shift()?.key ?? null)
    ),
  }));

  const parties = [...waiting].toSorted(
    ([one], [other]) =>
      appOrder(one) - appOrder(other) ||
      (one ?? "").localeCompare(other ?? "", "en")
  );

  for (const [app, left] of parties) {
    tables = withParty(
      tables,
      { app, keys: left.map(({ key }) => key) },
      inner
    );
  }

  return tables;
};

const shelvesOf = (tables: readonly SetTable[]) =>
  (tables.at(-1)?.shelf ?? 0) + 1;

interface RoomSize {
  /** How wide the room is inside. */
  readonly inner: number;
  readonly shelves: number;
}

/**
 * Seats `guests` in a room at tables of their apps. Whoever sat there `before` stays, a newcomer
 * takes the first empty seat at a table of its app, and only then does a table or a shelf come. A
 * room that would need more than its shelves is set anew, and when that is not enough, those that
 * rank last have no seat and are counted in `more`.
 */
export const seatIn = (
  before: readonly SetTable[],
  guests: readonly Guest[],
  { inner, shelves }: RoomSize
) => {
  if (guests.length === 0) {
    return { more: 0, tables: [] };
  }

  const ranks = new Map(guests.map(({ key, rank }) => [key, rank]));
  const had = new Set(before.flatMap(({ seats }) => seats));
  const fits = Math.max(1, Math.floor(inner / SEAT_W));

  for (
    let most = Math.min(guests.length, fits * shelves);
    most > 0;
    most -= 1
  ) {
    const chosen = new Set(
      chosenFor([...ranks.keys()], most, {
        had,
        rankOf: (key) => ranks.get(key) ?? 0,
      })
    );

    const some = guests.filter(({ key }) => chosen.has(key));

    for (const from of [before, []]) {
      const tables = setFor(from, some, inner);

      if (shelvesOf(tables) <= shelves) {
        return { more: guests.length - some.length, tables };
      }
    }
  }

  return { more: guests.length, tables: [] };
};
