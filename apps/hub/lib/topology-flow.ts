import { remember } from "@/lib/same";
import type { Line, Site, Thing } from "@/lib/topology";
import { unknownOn } from "@/lib/topology-words";

/** A thing with its place in the drawing of its machine, in rows from the top. */
export interface Placed {
  readonly thing: Thing;
  readonly y: number;
  /** Its place on a phone, where the domains of a project stand under it. */
  readonly yNarrow: number;
}

/** How a line looks. An `idle` one leads to what is not connected, or does not run and need not. */
export type LineLook = "failed" | "idle" | "look" | "whole";

/** One line of the drawing, between the places of its two ends. */
export interface Drawn {
  readonly from: Placed;
  readonly line: Line;
  readonly look: LineLook;
  readonly to: Placed;
}

/** What visitors, projects and databases do on one machine, with a place for each of them. */
export interface Flow {
  /** The databases no project uses. */
  readonly apart: readonly Thing[];
  readonly lines: readonly Drawn[];
  /** In the order a person reads them: a project, its domains, and then the databases it uses. */
  readonly placed: readonly Placed[];
  readonly rows: number;
  readonly rowsNarrow: number;
}

interface Served {
  readonly domains: readonly Thing[];
  readonly project: Thing;
}

interface Group {
  readonly databases: readonly Thing[];
  readonly served: readonly Served[];
}

const usesIn = (lines: Site["lines"]) =>
  lines.filter(({ kind }) => kind === "uses");

const reachedFrom = (id: string, uses: readonly Line[]) => {
  const ids = new Set([id]);

  for (const at of ids) {
    for (const { from, to } of uses) {
      if (from === at || to === at) {
        ids.add(from).add(to);
      }
    }
  }

  return ids;
};

const groupsOf = (things: Site["things"], lines: Site["lines"]) => {
  const byId = new Map<string, Thing>(things.map((thing) => [thing.id, thing]));
  const uses = usesIn(lines);
  const grouped = new Set<string>();
  const drawn = new Set<string>();

  const servedOf = (project: Thing) => {
    const domains = lines.flatMap(({ from, kind, to }) => {
      const domain = byId.get(from);

      const isMine = kind === "serves" && to === project.id;

      return isMine && domain !== undefined && !drawn.has(from) ? [domain] : [];
    });

    for (const { id } of domains) {
      drawn.add(id);
    }

    return { domains, project } satisfies Served;
  };

  return things.flatMap((thing) => {
    if (thing.kind !== "project" || grouped.has(thing.id)) {
      return [];
    }

    const ids = reachedFrom(thing.id, uses);
    const members = things.filter(({ id }) => ids.has(id));

    for (const id of ids) {
      grouped.add(id);
    }

    return [
      {
        databases: members.filter(({ kind }) => kind === "database"),
        served: members.flatMap((each) =>
          each.kind === "project" ? [servedOf(each)] : []
        ),
      } satisfies Group,
    ];
  });
};

const centred = (count: number, rows: number) => (index: number) =>
  (rows - count) / 2 + index;

const placedIn = (
  { databases, served }: Group,
  top: number,
  topNarrow: number
) => {
  const heights = served.map(({ domains }) => Math.max(1, domains.length));
  const wide = heights.reduce((sum, height) => sum + height, 0);
  const rows = Math.max(wide, databases.length);

  const narrow = served.reduce(
    (sum, { domains }) => sum + 1 + domains.length,
    0
  );

  const rowsNarrow = Math.max(narrow, databases.length);
  let y = top + (rows - wide) / 2;
  let yNarrow = topNarrow;

  const projects = served.map(({ domains, project }, index) => {
    const height = heights[index] ?? 1;
    const start = y;
    const startNarrow = yNarrow;

    y += height;
    yNarrow += 1 + domains.length;

    return {
      domains: domains.map((thing, at) => ({
        thing,
        y: start + at,
        yNarrow: startNarrow + 1 + at,
      })),
      project: {
        thing: project,
        y: start + (height - 1) / 2,
        yNarrow: startNarrow,
      },
    };
  });

  const at = centred(databases.length, rows);

  return {
    placed: [
      ...projects.flatMap(({ domains, project }) => [project, ...domains]),
      ...databases.map((thing, index) => ({
        thing,
        y: top + at(index),
        yNarrow: topNarrow + index,
      })),
    ] satisfies Placed[],
    rows,
    rowsNarrow,
  };
};

const lookOf = ({ holds, kind }: Line, from: Thing, to: Thing) => {
  if (kind === "serves" && from.trouble !== null) {
    return "look" satisfies LineLook;
  }

  if (!to.isUp && to.trouble === "failed") {
    return "failed" satisfies LineLook;
  }

  return (holds && to.isUp ? "whole" : "idle") satisfies LineLook;
};

const APART = 0.5;

/**
 * Where everything on a machine that visitors reach through a domain stands, worked out in rows and
 * without measuring anything, so the page is as tall before it is drawn as after. Projects that share a database
 * stand together, and nothing stands on anything else.
 */
export const flowOf = remember(
  (things: Site["things"], lines: Site["lines"]) => {
    const placed: Placed[] = [];
    let rows = 0;
    let rowsNarrow = 0;

    for (const group of groupsOf(things, lines)) {
      const start = rows === 0 ? 0 : rows + APART;
      const startNarrow = rowsNarrow === 0 ? 0 : rowsNarrow + APART;
      const next = placedIn(group, start, startNarrow);

      placed.push(...next.placed);
      rows = start + next.rows;
      rowsNarrow = startNarrow + next.rowsNarrow;
    }

    const byId = new Map(placed.map((each) => [each.thing.id, each]));

    return {
      apart: things.filter(
        ({ id, kind }) => kind === "database" && !byId.has(id)
      ),
      lines: lines.flatMap((line) => {
        const from = byId.get(line.from);
        const to = byId.get(line.to);

        return from === undefined || to === undefined
          ? []
          : [{ from, line, to, look: lookOf(line, from.thing, to.thing) }];
      }),
      placed,
      rows,
      rowsNarrow,
    } satisfies Flow;
  }
);

/** How tall the one line of a machine that tells nothing is, before it is drawn. */
export const QUIET_PX = 45;

const HEAD_PX = 61;
const ROW_PX = 40;
const PITCH_PX = 36;

/**
 * About how tall a machine is before it is drawn, so the page is as long from the start. `hasTalks`
 * says whether whom it talks to has a line there.
 */
export const heightOf = (site: Site, hasTalks: boolean) => {
  const { apart, rows } = flowOf(site.things, site.lines);

  const extra = [
    apart.length > 0,
    site.things.some(({ kind }) => kind === "service"),
    unknownOn(site.machine.of) !== null,
    hasTalks,
  ].filter(Boolean).length;

  return (
    HEAD_PX +
    (rows === 0 ? 0 : rows * PITCH_PX + ROW_PX - PITCH_PX + 8) +
    extra * ROW_PX
  );
};
