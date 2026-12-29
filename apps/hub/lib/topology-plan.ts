import { foldPiece, writtenBy } from "@/lib/topology-boxes";
import type { Form } from "@/lib/topology-boxes";
import { cellsOf, moreIdOf, placesOf } from "@/lib/topology-cells";
import type { Laid, Slots } from "@/lib/topology-cells";
import { cellIn, layoutOf } from "@/lib/topology-layout";
import type { Layout } from "@/lib/topology-layout";
import { createRouter } from "@/lib/topology-router";
import type { Lead, Route } from "@/lib/topology-router";
import type { Piece, Scene, Wire } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";

/** The room the map has, in px at the usual letter size. */
export interface Room {
  readonly form: Form;
  readonly height: number;
  readonly width: number;
}

/** A line of the map, and the wires of the scene that it stands for. */
export type Line = Lead & { readonly wires: readonly string[] };

interface Choice {
  readonly cell: number;
  readonly cols: number;
  readonly perRow: number;
}

/** Where everything on the map stands and how its lines run. It says nothing of how a thing is now. */
export interface Plan {
  readonly choice: Choice;
  /** The lines there was no way for, by the box that says so. */
  readonly dropped: ReadonlyMap<string, readonly Line[]>;
  /** What stands behind each icon that says how many more there are. */
  readonly hidden: ReadonlyMap<string, readonly string[]>;
  /** What the plan was made of. The plan stays while this does. */
  readonly key: string;
  readonly layout: Layout;
  readonly lines: ReadonlyMap<string, Line>;
  readonly routes: ReadonlyMap<string, Route>;
  readonly slots: ReadonlyMap<string, Slots>;
}

/** What a plan is made of. */
export interface Ask {
  /** What stands first when it is placed the first time: what wants the person, and what is there now. */
  readonly loud: ReadonlySet<string>;
  readonly measure: Measure;
  /** The icons that say how many more there are, and were opened. */
  readonly opened: ReadonlySet<string>;
  readonly room: Room;
  readonly scene: Scene;
}

/** The icon for the devices that the map does not show. */
export const MORE_DEVICES = "devices+";

const DEVICES_SHOWN = 6;
const MOST_COLUMNS = 5;
const MOST_BESIDE = 4;
const PHONE_COLUMNS = 3;
const MOST_ZOOM = 1.15;
const CELL_STEP = 8;

const WORTH = 0.8;

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, at) => from + at);

/** What a plan depends on: all that stands on the map and no state of it. */
export const keyOf = ({ opened, room, scene }: Omit<Ask, "loud" | "measure">) =>
  JSON.stringify([
    room,
    [...opened].toSorted(),
    scene.blocks,
    scene.devices,
    scene.tops,
    scene.yards,
    [scene.wires, scene.more].map((wires) =>
      wires.map(({ from, isMay, to }) => [from, to, isMay])
    ),
  ]);

const PLACES = "places";

const devicesIn = (
  devices: readonly Piece[],
  isOpen: boolean,
  places: Slots
) => {
  if (devices.length <= DEVICES_SHOWN) {
    return { hidden: [], shown: devices };
  }

  const line = devices.toSorted(
    (a, b) => (places.get(a.id) ?? 0) - (places.get(b.id) ?? 0)
  );

  const shown = isOpen ? line : line.slice(0, DEVICES_SHOWN - 1);
  const hidden = line.slice(shown.length).map(({ id }) => id);

  return {
    hidden,
    shown: [...shown, foldPiece(MORE_DEVICES, hidden.length)],
  };
};

const costOf = ({ height, width }: Layout, room: Room) => {
  const zoom = Math.min(MOST_ZOOM, room.width / width);

  return (
    Math.max(0, 1 - zoom) * 14 +
    Math.max(0, 0.85 - zoom) * 60 +
    Math.max(0, (height * zoom) / room.height - 1) * 2.2 +
    (height * width) / 4e6
  );
};

const choicesIn = ({ form }: Room, { blocks }: Scene) => {
  if (form === "phone") {
    return [{ cols: PHONE_COLUMNS, perRow: 1 } satisfies Omit<Choice, "cell">];
  }

  const most = Math.max(
    1,
    ...blocks.flatMap(({ zones }) => zones.map(({ parts }) => parts.length))
  );

  return range(1, Math.max(1, Math.min(MOST_BESIDE, blocks.length))).flatMap(
    (perRow) =>
      range(2, Math.max(2, Math.min(MOST_COLUMNS, most))).map(
        (cols) => ({ cols, perRow }) satisfies Omit<Choice, "cell">
      )
  );
};

/**
 * `wires` as lines between the icons that stand on the map, one for all that lead from the same to
 * the same. `seatOf` says which icon stands for a thing.
 */
export const linesOf = (
  wires: readonly Wire[],
  seatOf: (id: string) => string
) => {
  const lines = new Map<string, Line>();

  for (const { from, id, isMay, to } of wires) {
    const [at, on] = [seatOf(from), seatOf(to)];
    const key = `${at}>${on}`;
    const had = lines.get(key);

    if (at !== on) {
      lines.set(key, {
        from: at,
        id: key,
        isMay: isMay && (had?.isMay ?? true),
        to: on,
        wires: [...(had?.wires ?? []), id],
      });
    }
  }

  return lines;
};

const boxOf = ({ boxes, tiles }: Layout, end: string) => {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  let at = byId.get(tiles.get(end)?.parent ?? end);

  while (at !== undefined && at.kind === "zone") {
    at = byId.get(at.parent ?? "");
  }

  return at?.kind === "block" ? at.id : null;
};

const routing = function* routing(
  layout: Layout,
  lines: ReadonlyMap<string, Line>,
  measure: Measure
) {
  const router = createRouter(layout, measure);
  const routes = new Map<string, Route>();
  const lost: Line[] = [];

  for (const line of lines.values()) {
    yield;

    const route = router.route(line);

    if (route === null) {
      lost.push(line);
    } else {
      routes.set(line.id, route);
    }
  }

  return { lost, routes };
};

/**
 * Works out where everything on the map stands, in steps that are short enough for the page to
 * answer a person between them. `before` is the plan it had: what stood on it keeps its place where
 * it can, and another arrangement is taken only where it is much better.
 *
 * @yields {undefined} Nothing, between two steps.
 */
export const planning = function* planning(
  ask: Ask,
  before: Plan | null = null
) {
  const { loud, measure, opened, room, scene } = ask;
  const { form, width } = room;
  const written = writtenBy(measure);
  const slots = new Map(before?.slots);

  const placesIn = (id: string, pieces: readonly Piece[]) => {
    const key = `${PLACES} ${id}`;

    const places = placesOf(
      pieces.map((piece) => piece.id),
      slots.get(key) ?? new Map(),
      loud
    );

    slots.set(key, places);

    return places;
  };

  const devicePlaces = placesIn("devices", scene.devices);

  const devices = devicesIn(
    scene.devices,
    opened.has(MORE_DEVICES),
    devicePlaces
  );

  const places = new Map([
    ...(devices.shown.length === scene.devices.length
      ? devicePlaces
      : devices.shown.map(({ id }, at) => [id, at] as const)),
    ...scene.yards.flatMap(({ id, pieces }) => [...placesIn(id, pieces)]),
  ]);

  const shown = { ...scene, devices: devices.shown };

  const cell = Math.max(
    Math.ceil(cellIn(scene, { form, measure }) / CELL_STEP) * CELL_STEP,
    before?.layout.form === form ? before.choice.cell : 0
  );

  const laidIn = new Map<number, ReadonlyMap<string, readonly Laid[]>>();

  const laidBy = (cols: number) => {
    const had = laidIn.get(cols);

    if (had !== undefined) {
      return had;
    }

    const laid = new Map(
      scene.blocks.map((block) => {
        const key = `${block.id} ${cols}`;

        const made = cellsOf(block, cols, {
          loud,
          isOpen: opened.has(moreIdOf(block.id)),
          slots: slots.get(key) ?? new Map(),
        });

        slots.set(key, made.slots);

        return [block.id, made.zones] as const;
      })
    );

    laidIn.set(cols, laid);

    return laid;
  };

  const arranged = (
    { cols, perRow }: Omit<Choice, "cell">,
    crowded: ReadonlySet<string> = new Set()
  ) =>
    layoutOf(shown, {
      cell,
      cols,
      crowded,
      form,
      measure,
      perRow,
      width,
      written,
      before:
        before?.layout.form === form &&
        before.choice.cols === cols &&
        before.choice.perRow === perRow
          ? before.layout
          : null,
      laid: laidBy(cols),
      slots: places,
    });

  const tried: {
    choice: Omit<Choice, "cell">;
    cost: number;
    layout: Layout;
  }[] = [];

  for (const choice of choicesIn(room, scene)) {
    yield;

    const layout = arranged(choice);

    tried.push({ choice, layout, cost: costOf(layout, room) });
  }

  const [best] = tried.toSorted((a, b) => a.cost - b.cost);

  const had = tried.find(
    ({ choice }) =>
      choice.cols === before?.choice.cols &&
      choice.perRow === before.choice.perRow
  );

  const isKept =
    had !== undefined && best !== undefined && best.cost > had.cost * WORTH;

  const taken = isKept ? had : best;
  const { cols, perRow } = taken?.choice ?? { cols: PHONE_COLUMNS, perRow: 1 };

  const hidden = new Map<string, readonly string[]>([
    ...(devices.hidden.length === 0
      ? []
      : [[MORE_DEVICES, devices.hidden] as const]),
    ...[...laidBy(cols)].flatMap(([id, zones]) =>
      zones.flatMap((zone) =>
        zone.hidden.length === 0 ? [] : [[moreIdOf(id), zone.hidden] as const]
      )
    ),
  ]);

  const seats = new Map(
    [...hidden].flatMap(([icon, ids]) => ids.map((id) => [id, icon] as const))
  );

  const seatOf = (id: string) => seats.get(id) ?? id;
  const lines = linesOf(scene.wires, seatOf);

  const more = [...linesOf(scene.more, seatOf).values()].filter(
    ({ id }) => !lines.has(id)
  );

  const first = taken?.layout ?? arranged({ cols, perRow });

  yield;

  let made = { layout: first, ...(yield* routing(first, lines, measure)) };

  const lostIn = (lost: readonly Line[]) =>
    Map.groupBy(
      [...lost, ...more],
      ({ from, to }) => boxOf(first, from) ?? boxOf(first, to) ?? ""
    );

  if (made.lost.length + more.length > 0) {
    const layout = arranged(
      { cols, perRow },
      new Set(lostIn(made.lost).keys())
    );

    yield;
    made = { layout, ...(yield* routing(layout, lines, measure)) };
  }

  return {
    hidden,
    lines,
    slots,
    choice: { cell, cols, perRow },
    dropped: lostIn(made.lost),
    key: keyOf(ask),
    layout: made.layout,
    routes: made.routes,
  } satisfies Plan;
};

/** The plan of `ask` in one go. */
export const planOf = (ask: Ask, before: Plan | null = null) => {
  const steps = planning(ask, before);
  let step = steps.next();

  while (step.done !== true) {
    step = steps.next();
  }

  return step.value;
};
