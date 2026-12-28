import { hasMark, serviceBrand } from "@/lib/brands";
import { remember } from "@/lib/same";
import { idOf, WAYS_IN } from "@/lib/topology";
import type {
  Graph,
  Line,
  MachineThing,
  Site,
  Thing,
  WayIn,
} from "@/lib/topology";
import { isOnTailnet, isTailscale, partsOf } from "@/lib/topology-links";
import type { Link } from "@/lib/topology-links";
import { wiresOf } from "@/lib/topology-wires";
import type { Anchor, Dot, Wire } from "@/lib/topology-wires";
import { internetNotes, notesOn } from "@/lib/topology-words";

/** How the map stands in the room it has: two columns, two narrower ones, or one without lines. */
export type Form = "narrow" | "phone" | "wide";

const PHONE_BELOW = 640;
const NARROW_BELOW = 1000;

/** The form of a map that is `width` px wide at the usual letter size. One not measured yet is wide. */
export const formOf = (width: number) => {
  if (width === 0 || width >= NARROW_BELOW) {
    return "wide" satisfies Form;
  }

  return width < PHONE_BELOW
    ? ("phone" satisfies Form)
    : ("narrow" satisfies Form);
};

const ROOT_PX = 16;

/** A length of the drawing in rem, so that the map grows with the letters. */
export const remOf = (px: number) => `${px / ROOT_PX}rem`;

const COLUMNS = {
  narrow: { apart: 80, cards: 380, ways: 200 },
  phone: { apart: 0, cards: 320, ways: 320 },
  wide: { apart: 128, cards: 420, ways: 232 },
} satisfies Record<Form, { apart: number; cards: number; ways: number }>;

// WARNING: components/topology-card.tsx draws a card's parts this tall. A line ends at the middle of a row by these, and nothing is measured.
const HEAD = 44;
const ROW = 36;
const FOLD = 32;
const RULE = 1;
const PAD = 4;

const FOLD_END = "fold";

const MACHINES = "machines";

const BETWEEN_CARDS = 16;
const BETWEEN_WAYS = 32;
const WAYS_DOWN = 240;

/** The most machines the map draws whole. With more, only those with trouble are. */
export const FEW_MACHINES = 8;

const FEW_DEVICES = 6;

/** One row of a card, for the thing `id`. */
export interface Row {
  readonly id: string;
  /** Whether it is on the machine that has a row above it. */
  readonly isUnder: boolean;
}

/** The rows a press on the end of a card opens. */
export interface Fold {
  readonly count: number;
  /** Whether Tailscale is one of them, which is reached from outside the machine. */
  readonly hasTailscale: boolean;
  readonly isOpen: boolean;
  readonly rows: readonly Row[];
}

interface Pile {
  readonly fold: Fold | null;
  /** The thing or the way in that its head stands for. */
  readonly id: string;
  readonly kind: WayIn | "machine" | "machines";
  /** Rows of words under the others, for what no thing on the map says. */
  readonly notes: readonly string[];
  readonly rows: readonly Row[];
}

/**
 * A card of the map: a way in, a machine with what is on it, or the machines that have nothing
 * wrong, one row each.
 */
export interface Card extends Pile {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

/**
 * Where everything on the map stands, in px at the usual letter size. It is plain data that names
 * things by their id, so a poll that only moved a number gives one that says the same.
 */
export interface Drawing {
  readonly cards: readonly Card[];
  readonly dots: readonly Dot[];
  readonly form: Form;
  readonly height: number;
  readonly width: number;
  readonly wires: readonly Wire[];
}

/** What a person opened on the map, and what has to show whatever they opened. */
export interface Shown {
  readonly form: Form;
  /** The cards with an open fold, by id. */
  readonly open: ReadonlySet<string>;
  /** The things that have to have a row: the picked one, and what a search found. */
  readonly out: ReadonlySet<string>;
  /** Of many machines, the one whose row shows what is on it, by id. */
  readonly line: string | null;
  /** Of many machines, those drawn whole, by id. */
  readonly whole: ReadonlySet<string>;
}

const parted = <Item>(
  items: readonly Item[],
  isIn: (item: Item, at: number) => boolean
) => {
  const [inside, outside]: [Item[], Item[]] = [[], []];

  for (const [at, item] of items.entries()) {
    (isIn(item, at) ? inside : outside).push(item);
  }

  return [inside, outside] as const;
};

const isFolded = (thing: Thing) =>
  thing.kind === "service" &&
  thing.trouble === null &&
  (thing.of.reach === "machine" || isTailscale(thing));

const rowOf = ({ id }: Thing, isUnder = false) =>
  ({ id, isUnder }) satisfies Row;

const foldOf = (things: readonly Thing[], isOpen: boolean) =>
  things.length === 0
    ? null
    : ({
        count: things.length,
        hasTailscale: things.some(isTailscale),
        rows: isOpen ? things.map((thing) => rowOf(thing)) : [],
        isOpen,
      } satisfies Fold);

const joinedTo = (start: string, uses: readonly Line[]) => {
  const joined = new Set([start]);

  for (const at of joined) {
    for (const { from, to } of uses) {
      if (from === at || to === at) {
        joined.add(from).add(to);
      }
    }
  }

  return joined;
};

const isUnmarked = (thing: Thing) =>
  thing.kind === "service" &&
  !hasMark(serviceBrand(thing.of.unit ?? thing.of.name));

const visited = remember((things: Site["things"], lines: Site["lines"]) => {
  const byId = new Map(things.map((thing) => [thing.id, thing]));
  const serves = lines.filter(({ kind }) => kind === "serves");
  const uses = lines.filter(({ kind }) => kind === "uses");
  const order = new Set<string>();

  const lead = (to: string) => {
    for (const each of serves) {
      if (each.to === to) {
        order.add(each.from);
      }
    }
  };

  for (const { to } of serves) {
    if (!byId.has(to)) {
      lead(to);
    }
  }

  for (const { id, kind } of things) {
    if (kind === "project" && !order.has(id)) {
      const joined = joinedTo(id, uses);

      for (const each of things) {
        if (joined.has(each.id)) {
          lead(each.id);
          order.add(each.id);
        }
      }
    }
  }

  for (const { id } of things.toSorted(
    (a, b) => Number(isUnmarked(a)) - Number(isUnmarked(b))
  )) {
    order.add(id);
  }

  return [...order].flatMap((id) => byId.get(id) ?? []);
});

const pileOf = (site: Site, { open, out }: Shown) => {
  const { lines, machine, things } = site;
  const { id } = machine;
  const isOpen = open.has(id);

  const [rows, folded] = parted(visited(things, lines), (thing) =>
    isFolded(thing) ? !isOpen && out.has(thing.id) : true
  );

  return {
    fold: foldOf(folded, isOpen),
    kind: "machine",
    notes: notesOn(site),
    rows: rows.map((thing) => rowOf(thing)),
    id,
  } satisfies Pile;
};

const listOf = (sites: readonly Site[], { line, out }: Shown) =>
  ({
    fold: null,
    id: MACHINES,
    kind: "machines",
    notes: [],
    rows: sites.flatMap(({ lines, machine, things }) => [
      rowOf(machine),
      ...visited(things, lines).flatMap((thing) =>
        out.has(thing.id) || (line === machine.id && !isFolded(thing))
          ? [rowOf(thing, true)]
          : []
      ),
    ]),
  }) satisfies Pile;

const internetOf = (graph: Graph, links: readonly Link[]) =>
  ({
    fold: null,
    id: "internet",
    kind: "internet",
    notes: internetNotes(graph, links),
    rows: [],
  }) satisfies Pile;

const tailscaleOf = (
  devices: readonly MachineThing[],
  { open, out }: Shown
) => {
  const isOpen = open.has("tailscale");

  const ordered = devices.toSorted((a, b) => Number(b.isUp) - Number(a.isUp));

  const [rows, folded] = parted(
    ordered,
    (device, at) =>
      ordered.length <= FEW_DEVICES + 1 ||
      at < FEW_DEVICES ||
      (!isOpen && out.has(device.id))
  );

  return {
    fold: foldOf(folded, isOpen),
    id: "tailscale",
    kind: "tailscale",
    notes: devices.length === 0 ? ["No other device on it"] : [],
    rows: rows.map((device) => rowOf(device)),
  } satisfies Pile;
};

const blockOf = (rows: number, room: number) =>
  rows === 0 ? 0 : RULE + PAD * 2 + rows * room;

const heightOf = ({ fold, notes, rows }: Pile) =>
  RULE * 2 +
  HEAD +
  blockOf(rows.length + notes.length, ROW) +
  (fold === null ? 0 : RULE + FOLD + blockOf(fold.rows.length, ROW));

const HEAD_MIDDLE = RULE + HEAD / 2;
const FIRST_MIDDLE = RULE + HEAD + RULE + PAD + ROW / 2;

const middlesOf = ({ fold, id, notes, rows }: Pile) => {
  const listed = rows.length + notes.length;
  const end = RULE + HEAD + blockOf(listed, ROW);

  return new Map([
    [id, HEAD_MIDDLE],
    ...rows.map((row, at) => [row.id, FIRST_MIDDLE + at * ROW] as const),
    ...(fold === null
      ? []
      : [
          [FOLD_END, end + RULE + FOLD / 2] as const,
          ...fold.rows.map(
            (row, at) =>
              [
                row.id,
                end + RULE + FOLD + RULE + PAD + ROW / 2 + at * ROW,
              ] as const
          ),
        ]),
  ]);
};

const tallOf = (piles: readonly Pile[], between: number) =>
  piles.reduce((sum, pile) => sum + heightOf(pile) + between, -between);

interface Column {
  readonly between: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

const stacked = (piles: readonly Pile[], { between, width, x, y }: Column) => {
  let top = y;

  return piles.map((pile) => {
    const height = heightOf(pile);
    const card = { ...pile, height, width, x, y: top } satisfies Card;

    top += height + between;

    return card;
  });
};

const machineIdOf = (name: string) =>
  idOf({ kind: "machine", machine: name, name });

const placesOf = (cards: readonly Card[]) => {
  const places = new Map<string, Anchor>();

  for (const card of cards) {
    for (const [id, middle] of middlesOf(card)) {
      places.set(id === FOLD_END ? `${card.id} ${id}` : id, {
        left: card.x,
        right: card.x + card.width,
        y: card.y + middle,
      });
    }
  }

  return places;
};

const anchorsOf = (
  cards: readonly Card[],
  { things }: Graph,
  listed: readonly Site[]
) => {
  const places = placesOf(cards);
  const ids = new Set(listed.map(({ machine }) => machine.id));

  const isAllOn = listed.every(
    ({ machine }) => !machine.isUp || isOnTailnet(machine)
  );

  return (link: Link, end: "from" | "to") => {
    const id = link[end];

    if (link.from === "tailscale" && isAllOn && ids.has(id)) {
      return places.get(MACHINES) ?? null;
    }

    const on = machineIdOf(things.get(id)?.machine ?? "");

    return (
      places.get(id) ??
      places.get(`${on} ${FOLD_END}`) ??
      places.get(on) ??
      null
    );
  };
};

const sidesOf = (graph: Graph, links: readonly Link[], shown: Shown) => {
  const { devices, servers } = partsOf(graph);
  const isFew = servers.length <= FEW_MACHINES;

  const [whole, listed] = parted(
    servers,
    ({ machine }) => isFew || shown.whole.has(machine.id)
  );

  const hasTailscale =
    devices.length > 0 ||
    servers.some(({ machine }) => machine.of.tailscale !== null);

  return {
    listed,
    machines: [
      ...whole.map((site) => pileOf(site, shown)),
      ...(listed.length === 0 ? [] : [listOf(listed, shown)]),
    ],
    ways: [
      internetOf(graph, links),
      ...(hasTailscale ? [tailscaleOf(devices, shown)] : []),
    ],
  };
};

/**
 * Where everything stands: the ways in at the left, the machines at the right, and the lines of
 * `links` between them. On a phone it is one column, which has no lines and takes the height its
 * words need.
 */
export const mapOf = (graph: Graph, links: readonly Link[], shown: Shown) => {
  const { listed, machines, ways } = sidesOf(graph, links, shown);
  const columns = COLUMNS[shown.form];
  const tall = tallOf(machines, BETWEEN_CARDS);
  const low = tallOf(ways, BETWEEN_WAYS);
  const height = Math.max(tall, low);

  const cards = [
    ...stacked(ways, {
      between: BETWEEN_WAYS,
      width: columns.ways,
      x: 0,
      y: Math.min((height - low) / 2, WAYS_DOWN),
    }),
    ...stacked(machines, {
      between: BETWEEN_CARDS,
      width: columns.cards,
      x: columns.ways + columns.apart,
      y: (height - tall) / 2,
    }),
  ];

  const { dots, room, wires } =
    shown.form === "phone"
      ? { dots: [], room: 0, wires: [] }
      : wiresOf(links, anchorsOf(cards, graph, listed));

  return {
    form: shown.form,
    width: columns.ways + columns.apart + columns.cards + room,
    cards,
    dots,
    height,
    wires,
  } satisfies Drawing;
};

/** The machines of `graph` that have trouble on them, by id. */
export const troubledIn = ({ sites }: Graph) =>
  sites.flatMap(({ machine, things }) =>
    machine.trouble !== null || things.some(({ trouble }) => trouble !== null)
      ? [machine.id]
      : []
  );

/** Whether `card` is a way in, which stands at the left. */
export const isWay = ({ kind }: Pick<Card, "kind">) =>
  WAYS_IN.some((way) => way === kind);

/** The first of `ids` on the map, from its top, or null where none of them has a row. */
export const firstOn = (
  { cards }: Pick<Drawing, "cards">,
  ids: ReadonlySet<string>
) =>
  cards
    .flatMap(({ fold, id, rows }) => [
      id,
      ...rows.map((row) => row.id),
      ...(fold?.rows ?? []).map((row) => row.id),
    ])
    .find((id) => ids.has(id)) ?? null;

const URGENCY = { failed: 0, look: 1 };

/** Everything that wants the person, what failed first. */
export const wantedIn = ({ sites }: Pick<Graph, "sites">) =>
  sites
    .flatMap(({ machine, things }) =>
      [machine, ...things].flatMap((thing) =>
        thing.trouble === null ? [] : [{ at: URGENCY[thing.trouble], thing }]
      )
    )
    .toSorted((a, b) => a.at - b.at)
    .map(({ thing }) => thing);
