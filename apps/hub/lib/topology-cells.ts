import type { Block, Part, Zone } from "@/lib/topology-scene";

/** Where a thing stands in its zone. */
export interface Cell {
  readonly column: number;
  readonly id: string;
  readonly row: number;
}

/** The things of one zone in columns and rows, and those that stand behind one icon. */
export interface Laid {
  readonly cells: readonly Cell[];
  readonly hidden: readonly string[];
  readonly zone: Zone;
}

/** Which place of its group each thing had, so that one that comes or goes leaves the others there. */
export type Slots = ReadonlyMap<string, number>;

/** What the cells of a machine depend on besides what is on it. */
export interface Ground {
  /** Whether everything that only the machine reaches is shown. */
  readonly isOpen: boolean;
  /** The things that want the person, which come first when they are placed the first time. */
  readonly loud: ReadonlySet<string>;
  readonly slots: Slots;
}

/** What the icon is called that stands for the things a zone does not show. */
export const moreIdOf = (machine: string) => `${machine}+`;

const range = (count: number) => Array.from({ length: count }, (_, at) => at);

interface Group {
  readonly cells: readonly Cell[];
  readonly rows: number;
}

const loudFirst = (parts: readonly Part[], loud: Ground["loud"]) =>
  parts.toSorted((a, b) => Number(loud.has(b.id)) - Number(loud.has(a.id)));

type Placed = readonly (readonly [slot: number, id: string])[];

const slotted = (
  parts: readonly Part[],
  { group, slots }: { group: string; slots: Map<string, number> },
  wanted: (part: Part, isFree: (slot: number) => boolean) => number
) => {
  const taken = new Map<number, string>();
  const fresh: Part[] = [];

  for (const part of parts) {
    const had = slots.get(`${group} ${part.id}`);

    if (had === undefined || taken.has(had)) {
      fresh.push(part);
    } else {
      taken.set(had, part.id);
    }
  }

  for (const part of fresh) {
    taken.set(
      wanted(part, (slot) => !taken.has(slot)),
      part.id
    );
  }

  for (const [slot, id] of taken) {
    slots.set(`${group} ${id}`, slot);
  }

  return [...taken].toSorted(([a], [b]) => a - b);
};

const firstFree = (_: Part, isFree: (slot: number) => boolean) => {
  let slot = 0;

  while (!isFree(slot)) {
    slot += 1;
  }

  return slot;
};

const dense = (cells: readonly Cell[]) => {
  const rows = [...new Set(cells.map(({ row }) => row))].toSorted(
    (a, b) => a - b
  );

  return {
    cells: cells.map((cell) => ({ ...cell, row: rows.indexOf(cell.row) })),
    rows: rows.length,
  } satisfies Group;
};

const inRows = (slots: Placed, cols: number) =>
  dense(
    slots.map(([slot, id]) => ({
      id,
      column: slot % cols,
      row: Math.floor(slot / cols),
    }))
  );

const besideFront = (slots: Placed, cols: number) =>
  dense(
    slots.map(([slot, id]) => {
      if (slot < cols || cols === 1) {
        return { id, column: slot % cols, row: Math.floor(slot / cols) };
      }

      const after = slot - cols;

      return {
        id,
        column: 1 + (after % (cols - 1)),
        row: 1 + Math.floor(after / (cols - 1)),
      };
    })
  );

const stacked = (groups: readonly Group[]) => {
  let row = 0;

  return groups.flatMap(({ cells, rows }) => {
    const from = row;

    row += rows;

    return cells.map((cell) => ({ ...cell, row: cell.row + from }));
  });
};

const underUsers =
  (
    above: ReadonlyMap<string, number>,
    users: Map<string, string[]>,
    cols: number,
    bases: number
  ) =>
  (part: Part, isFree: (slot: number) => boolean) => {
    if (part.kind !== "base") {
      return firstFree(part, isFree);
    }

    const columns = (users.get(part.id) ?? []).flatMap(
      (id) => above.get(id) ?? []
    );

    const middle =
      columns.length === 0
        ? cols
        : columns.reduce((sum, each) => sum + each, 0) / columns.length;

    const rows = Math.ceil(bases / cols);

    const [near] = range(rows * cols)
      .filter(isFree)
      .toSorted(
        (a, b) =>
          Math.floor(a / cols) - Math.floor(b / cols) ||
          Math.abs((a % cols) - middle) - Math.abs((b % cols) - middle) ||
          a - b
      );

    return near ?? firstFree(part, isFree);
  };

const usersOf = ({ zones }: Pick<Block, "zones">) => {
  const users = new Map<string, string[]>();

  for (const { id, uses } of zones.flatMap(({ parts }) => parts)) {
    for (const base of uses) {
      users.set(base, [...(users.get(base) ?? []), id]);
    }
  }

  return users;
};

const isFlow = ({ kind }: Part) => kind === "front" || kind === "project";

interface Placing extends Omit<Ground, "slots"> {
  readonly slots: Map<string, number>;
}

const openZone = (zone: Zone, cols: number, { loud, slots }: Placing) => {
  const flow = zone.parts
    .filter(isFlow)
    .toSorted(
      (a, b) => Number(b.kind === "front") - Number(a.kind === "front")
    );

  const rest = loudFirst(
    zone.parts.filter((part) => !isFlow(part)),
    loud
  );

  const hasFront = flow.some(({ kind }) => kind === "front");
  const at = (group: string) => ({ group: `${zone.reach} ${group}`, slots });
  const listed = slotted(rest, at("rest"), firstFree);
  const led = slotted(flow, at("flow"), firstFree);

  if (zone.parts.length <= cols) {
    const last = (listed.at(-1)?.[0] ?? -1) + 1;

    const line = [
      ...listed,
      ...led.map(([slot, id]) => [slot + last, id] as const),
    ];

    if (line.every(([slot]) => slot < cols)) {
      return inRows(line, cols).cells;
    }
  }

  return stacked([
    inRows(listed, cols),
    hasFront ? besideFront(led, cols) : inRows(led, cols),
  ]);
};

const closedZone = (
  zone: Zone,
  cols: number,
  {
    above,
    ground: { isOpen, loud, slots },
    users,
  }: {
    above: ReadonlyMap<string, number>;
    ground: Placing;
    users: Map<string, string[]>;
  }
) => {
  const flow = inRows(
    slotted(
      zone.parts.filter(isFlow),
      { group: "machine flow", slots },
      firstFree
    ),
    cols
  );

  const columns = new Map([
    ...above,
    ...flow.cells.map(({ column, id }) => [id, column] as const),
  ]);

  const bases = zone.parts.filter(({ kind }) => kind === "base");

  const placed = slotted(
    [
      ...bases,
      ...loudFirst(
        zone.parts.filter((part) => !isFlow(part) && part.kind !== "base"),
        loud
      ),
    ],
    { group: "machine rest", slots },
    underUsers(columns, users, cols, bases.length)
  );

  const rows = Math.ceil(bases.length / cols) + (bases.length > 0 ? 1 : 2);
  const most = rows * cols;

  if (placed.every(([slot]) => slot < most)) {
    return { cells: stacked([flow, inRows(placed, cols)]), hidden: [] };
  }

  if (isOpen) {
    const end = (placed.at(-1)?.[0] ?? 0) + 1;

    return {
      cells: stacked([flow, inRows([...placed, [end, ""]], cols)]),
      hidden: [],
    };
  }

  const shown = placed.filter(([slot]) => slot < most - 1);

  return {
    cells: stacked([flow, inRows([...shown, [most - 1, ""]], cols)]),
    hidden: placed.slice(shown.length).map(([, id]) => id),
  };
};

/**
 * The things of a machine in `cols` columns, zone by zone. What only listens comes first, so that a
 * line from the side is short. The projects have rows of their own under what leads to them, and a
 * database stands under what uses it. Of what only the machine reaches, the last stand behind one
 * icon until somebody opens it, and then that icon hides them again.
 */
export const cellsOf = (
  block: Pick<Block, "id" | "zones">,
  cols: number,
  before: Ground
) => {
  const users = usersOf(block);
  const above = new Map<string, number>();
  const had = new Map(before.slots);
  const ground = { ...before, slots: had } satisfies Placing;

  const zones = block.zones.map((zone) => {
    const { cells, hidden } =
      zone.reach === "machine"
        ? closedZone(zone, cols, { above, ground, users })
        : { cells: openZone(zone, cols, ground), hidden: [] };

    for (const { column, id } of cells) {
      above.set(id, column);
    }

    return {
      cells: cells.map((cell) =>
        cell.id === "" ? { ...cell, id: moreIdOf(block.id) } : cell
      ),
      hidden,
      zone,
    } satisfies Laid;
  });

  return { slots: had satisfies Slots, zones };
};

/** The places in one row of `ids`: each the one it had, and a new one the first that is free. */
export const placesOf = (
  ids: readonly string[],
  before: Slots,
  loud: ReadonlySet<string>
) => {
  const taken = new Set(ids.flatMap((id) => before.get(id) ?? []));
  const places = new Map<string, number>();
  let free = 0;

  for (const id of ids.toSorted(
    (a, b) => Number(loud.has(b)) - Number(loud.has(a))
  )) {
    const had = before.get(id);

    if (had === undefined) {
      while (taken.has(free)) {
        free += 1;
      }

      taken.add(free);
    }

    places.set(id, had ?? free);
  }

  return places satisfies Slots;
};
