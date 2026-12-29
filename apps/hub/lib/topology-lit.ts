import type { Graph } from "@/lib/topology";
import type { Layout } from "@/lib/topology-layout";
import type { Look } from "@/lib/topology-links";
import { linesOf } from "@/lib/topology-plan";
import type { Line, Plan } from "@/lib/topology-plan";
import { createRouter } from "@/lib/topology-router";
import type { Route } from "@/lib/topology-router";
import { seatsOf } from "@/lib/topology-scene";
import type { Wire } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";
import type { Step, Way } from "@/lib/topology-way";

/** A line as the map draws it now. */
export interface Drawn {
  readonly look: Look;
  readonly route: Route;
}

/** What stands out on the map: a way and all that belongs to it, by what stands there. */
export interface Bright {
  /** The boxes and the icons, by id. */
  readonly ids: ReadonlySet<string>;
  /** Whether its lines have room only while the others are not drawn. */
  readonly isAlone: boolean;
  readonly lines: readonly Drawn[];
  /** The number each icon or box wears. */
  readonly steps: ReadonlyMap<string, Step>;
  /** How many of its lines have no room even then, as a machine with very many may have on a phone. */
  readonly unseen: number;
}

const OVER = { broken: 0, known: 2, may: 1 } satisfies Record<Look, number>;

const WORST = { broken: 0, known: 1, may: 2 } satisfies Record<Look, number>;

const lookOf = (line: Line, looks: ReadonlyMap<string, Look | null>) => {
  const [worst = null] = line.wires
    .flatMap((id) => looks.get(id) ?? [])
    .toSorted((a, b) => WORST[a] - WORST[b]);

  return worst;
};

const looksOf = (wires: readonly Wire[]) =>
  new Map(wires.map(({ id, look }) => [id, look]));

const inOrder = (lines: readonly Drawn[]) =>
  lines.toSorted((a, b) => OVER[a.look] - OVER[b.look]);

/** The lines of `plan` with how each stands now. What is offline is reached by nothing. */
export const linesNow = (
  { lines, routes }: Pick<Plan, "lines" | "routes">,
  wires: readonly Wire[]
) => {
  const looks = looksOf(wires);

  return inOrder(
    [...lines.values()].flatMap((line) => {
      const look = lookOf(line, looks);
      const route = routes.get(line.id);

      return look === null || route === undefined ? [] : [{ look, route }];
    })
  );
};

/** How many lines there is no room for, by the box that says so. */
export const unseenIn = (
  { dropped }: Pick<Plan, "dropped">,
  wires: readonly Wire[]
) => {
  const looks = looksOf(wires);

  return new Map(
    [...dropped].map(([box, lines]) => [
      box,
      lines.filter((line) => lookOf(line, looks) !== null).length,
    ])
  );
};

/** Which icon or box stands on the map for each thing that has none of its own. */
export const seatingOf = (
  graph: Graph,
  { hidden, layout }: Pick<Plan, "hidden" | "layout">
) => {
  const whole = new Set(
    layout.boxes.flatMap(({ id, kind }) => (kind === "block" ? [id] : []))
  );

  const seats = seatsOf(graph, whole);

  const folds = new Map(
    [...hidden].flatMap(([fold, ids]) => ids.map((id) => [id, fold] as const))
  );

  return (id: string) => {
    const seat = seats.get(id) ?? id;

    return folds.get(seat) ?? seat;
  };
};

/** The icons and the boxes `seats` with every box that one of them stands in. */
export const withBoxes = (
  { boxes, tiles }: Pick<Layout, "boxes" | "tiles">,
  seats: Iterable<string>
) => {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const all = new Set<string>();

  for (const seat of seats) {
    let at = tiles.get(seat)?.parent ?? byId.get(seat)?.parent ?? null;

    all.add(seat);

    while (at !== null && !all.has(at)) {
      all.add(at);
      at = byId.get(at)?.parent ?? null;
    }
  }

  return all;
};

const MOST_LOST = 8;
const TURNS = 4;

interface Run {
  readonly isAlone: boolean;
  readonly made: ReadonlyMap<string, Route>;
}

const createRuns = ({ layout, routes }: Plan, measure: Measure) => {
  const known = new Map<string, Run>();
  let router: ReturnType<typeof createRouter> | null = null;

  const run = (
    wanted: readonly Line[],
    { beside, most }: { beside: Iterable<Route>; most: number }
  ) => {
    router ??= createRouter(layout, measure);
    router.clear();

    for (const each of beside) {
      router.add(each);
    }

    const made = new Map<string, Route>();
    let lost = 0;

    for (const line of wanted) {
      const route = lost < most ? router.route(line) : null;

      if (route === null) {
        lost += 1;
      } else {
        made.set(line.id, route);
      }
    }

    return made;
  };

  const alone = (lines: readonly Line[]) => {
    let order = lines;
    let most: ReadonlyMap<string, Route> = new Map();

    for (let turn = 0; turn < TURNS && most.size < lines.length; turn += 1) {
      const made = run(order, { beside: [], most: MOST_LOST });
      const isMade = Map.groupBy(order, ({ id }) => made.has(id));

      order = [...(isMade.get(false) ?? []), ...(isMade.get(true) ?? [])];
      most = made.size > most.size ? made : most;
    }

    return most;
  };

  const runOf = (lines: readonly Line[]) => {
    const had = new Map<string, Route>();
    const missing: Line[] = [];

    for (const line of lines) {
      const route = routes.get(line.id);

      if (route === undefined) {
        missing.push(line);
      } else {
        had.set(line.id, route);
      }
    }

    if (missing.length === 0) {
      return { isAlone: false, made: had } satisfies Run;
    }

    const among = run(missing, { beside: routes.values(), most: 1 });

    if (among.size === missing.length) {
      return {
        isAlone: false,
        made: new Map([...had, ...among]),
      } satisfies Run;
    }

    const beside = run(missing, { beside: had.values(), most: 1 });

    return {
      isAlone: true,
      made:
        beside.size === missing.length
          ? new Map([...had, ...beside])
          : alone([...missing, ...lines.filter(({ id }) => had.has(id))]),
    } satisfies Run;
  };

  return (lines: readonly Line[]) => {
    const key = lines.map(({ id }) => id).join("\n");
    const made = known.get(key) ?? runOf(lines);

    known.set(key, made);

    return made;
  };
};

/**
 * Finds what stands out for a way on `plan`. The lines of the way that the map does not draw by
 * itself are run now, among the others where there is room for them, and else with none beside them.
 */
export const createLight = (plan: Plan, measure: Measure) => {
  const runFor = createRuns(plan, measure);

  return ({ ids, steps, wires }: Way, seatOf: (id: string) => string) => {
    const lines = [...linesOf(wires, seatOf).values()];
    const looks = looksOf(wires);
    const { isAlone, made } = runFor(lines);

    const drawn = lines.flatMap((line) => {
      const look = lookOf(line, looks);

      return look === null ? [] : [{ look, route: made.get(line.id) }];
    });

    const seen = drawn.flatMap(({ look, route }) =>
      route === undefined ? [] : [{ look, route }]
    );

    return {
      isAlone,
      ids: withBoxes(plan.layout, [...ids].map(seatOf)),
      lines: inOrder(seen),
      steps: new Map(
        steps.toReversed().map((step) => [seatOf(step.on), step] as const)
      ),
      unseen: drawn.length - seen.length,
    } satisfies Bright;
  };
};
