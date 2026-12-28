import { WAYS_IN } from "@/lib/topology";
import type { WayIn } from "@/lib/topology";
import type { Link, Look } from "@/lib/topology-links";

/** Where the lines of a row end: at the left of its card, or at the right for those that talked. */
export interface Anchor {
  readonly left: number;
  readonly right: number;
  readonly y: number;
}

/**
 * The way a line goes: from `start` across to `turn`, up or down there, and across again to `end`.
 * Lines with the same `start`, `turn` and `y1` lie on one another until each leaves for its row.
 */
interface Elbow {
  readonly end: number;
  readonly start: number;
  readonly turn: number;
  readonly y1: number;
  readonly y2: number;
}

/** A line as it is drawn. It stands for every link that would be drawn over it. */
export interface Wire {
  readonly elbow: Elbow;
  /** The keys of its links. */
  readonly keys: readonly string[];
  readonly look: Look;
}

/** The end of one or more lines. */
export interface Dot {
  readonly keys: readonly string[];
  readonly look: Look;
  readonly x: number;
  readonly y: number;
}

const CORNER = 8;

const TURNS_AT = {
  device: 0.48,
  internet: 0.62,
  tailscale: 0.34,
} satisfies Record<WayIn | "device", number>;

const LANE = 12;
const FIRST_LANE = 20;
const LANES = 10;

const dropOf = ({ y1, y2 }: Elbow) => Math.abs(y2 - y1);

const cornerOf = (elbow: Elbow) =>
  Math.min(
    CORNER,
    dropOf(elbow) / 2,
    Math.abs(elbow.turn - elbow.start),
    Math.abs(elbow.end - elbow.turn)
  );

const isFlat = (elbow: Elbow) => dropOf(elbow) < 1;

const trunkOf = (elbow: Elbow) => {
  const { start, turn, y1, y2 } = elbow;
  const corner = cornerOf(elbow);
  const down = Math.sign(y2 - y1) * corner;
  const on = Math.sign(turn - start) * corner;

  return `M${start} ${y1}H${turn - on}Q${turn} ${y1} ${turn} ${y1 + down}V${y2 - down}`;
};

const branchOf = (elbow: Elbow) => {
  const { end, turn, y1, y2 } = elbow;
  const corner = cornerOf(elbow);
  const from = y2 - Math.sign(y2 - y1) * corner;
  const on = Math.sign(end - turn) * corner;

  return `M${turn} ${from}Q${turn} ${y2} ${turn + on} ${y2}H${end}`;
};

const runOf = (elbow: Elbow) => {
  const { start, turn, y1, y2 } = elbow;

  return dropOf(elbow) < CORNER * 2
    ? `${start} ${turn} ${y1} ${y2}`
    : `${start} ${turn} ${y1} ${Math.sign(y2 - y1)}`;
};

const trunksOf = (elbows: readonly Elbow[]) =>
  [...Map.groupBy(elbows, runOf).values()].flatMap((run) =>
    run
      .toSorted((a, b) => dropOf(b) - dropOf(a))
      .slice(0, 1)
      .map(trunkOf)
  );

const surest = (links: readonly Pick<Link, "look">[]) =>
  (["broken", "known", "may"] as const).find((look) =>
    links.some((link) => link.look === look)
  ) ?? "may";

const keysOf = (links: readonly Link[]) => links.map(({ key }) => key);

interface Drawn {
  readonly dots: readonly Dot[];
  readonly wire: Wire;
}

type AnchorOf = (link: Link, end: "from" | "to") => Anchor | null;

const endsOf = (link: Link, anchorOf: AnchorOf) => {
  const [from, to] = [anchorOf(link, "from"), anchorOf(link, "to")];

  return from === null || to === null ? null : ([from, to] as const);
};

const drawnOver = (
  links: readonly Link[],
  anchorOf: AnchorOf,
  turnsAt: number
) => {
  const byEnds = new Map<string, { at: Anchor; from: Anchor; own: Link[] }>();

  for (const link of links) {
    const ends = endsOf(link, anchorOf)?.toSorted((a, b) => a.left - b.left);
    const [from, at] = ends ?? [];

    if (from !== undefined && at !== undefined) {
      const key = `${from.y} ${at.y}`;
      const row = byEnds.get(key) ?? { at, from, own: [] };

      row.own.push(link);
      byEnds.set(key, row);
    }
  }

  return [...byEnds.values()].map(({ at, from, own }) => {
    const keys = keysOf(own);
    const look = surest(own);

    const elbow = {
      end: at.left,
      start: from.right,
      turn: Math.round(from.right + (at.left - from.right) * turnsAt),
      y1: from.y,
      y2: at.y,
    };

    return {
      dots: [
        { keys, look: "known", x: from.right, y: from.y },
        { keys, look, x: at.left, y: at.y },
      ],
      wire: { elbow, keys, look },
    } satisfies Drawn;
  });
};

interface Span {
  readonly bottom: number;
  readonly links: Link[];
  readonly right: number;
  readonly tells: Set<number>;
  readonly top: number;
}

const spansOf = (links: readonly Link[], anchorOf: AnchorOf) => {
  const spans = new Map<string, Span>();

  for (const link of links) {
    const [from, to] = endsOf(link, anchorOf) ?? [];

    if (from !== undefined && to !== undefined && from.y !== to.y) {
      const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
      const key = `${top} ${bottom}`;

      const span = spans.get(key) ?? {
        links: [],
        right: from.right,
        tells: new Set(),
        bottom,
        top,
      };

      span.links.push(link);
      span.tells.add(to.y);
      spans.set(key, span);
    }
  }

  return [...spans.values()].toSorted(
    (a, b) => a.bottom - a.top - (b.bottom - b.top) || a.top - b.top
  );
};

const laneFor = (lanes: Span[][], { bottom, top }: Span) => {
  const free = lanes.findIndex((lane) =>
    lane.every((other) => other.bottom < top || other.top > bottom)
  );

  return Math.min(free === -1 ? lanes.length : free, LANES - 1);
};

const drawnBeside = (links: readonly Link[], anchorOf: AnchorOf) => {
  const lanes: Span[][] = [];

  const drawn = spansOf(links, anchorOf).map((span) => {
    const at = laneFor(lanes, span);
    const { bottom, right, tells, top } = span;
    const keys = keysOf(span.links);

    lanes[at] = [...(lanes[at] ?? []), span];

    const elbow = {
      end: right,
      start: right,
      turn: right + FIRST_LANE + LANE * at,
      y1: top,
      y2: bottom,
    };

    return {
      dots: [...tells].map(
        (y) => ({ look: "known", x: right, keys, y }) satisfies Dot
      ),
      wire: { look: "known", elbow, keys },
    } satisfies Drawn;
  });

  return {
    drawn,
    room: lanes.length === 0 ? 0 : FIRST_LANE + LANE * lanes.length,
  };
};

const together = (dots: readonly Dot[]) =>
  [...Map.groupBy(dots, ({ x, y }) => `${x} ${y}`).values()].flatMap((own) => {
    const [first] = own;

    return first === undefined
      ? []
      : [
          {
            ...first,
            keys: own.flatMap(({ keys }) => keys),
            look: surest(own),
          } satisfies Dot,
        ];
  });

/**
 * The lines between the rows that `anchorOf` places, and the room those beside the cards take. Two
 * machines that talked have theirs beside the cards, and a device has it between the columns. A
 * link to what has no place is left out, and links that would lie on one another are one line.
 */
export const wiresOf = (links: readonly Link[], anchorOf: AnchorOf) => {
  const leading = links.filter(({ kind }) => kind === "leads");

  const { across = [], beside = [] } = Object.groupBy(
    links.filter(({ kind }) => kind === "talks"),
    (link) => {
      const [from, to] = endsOf(link, anchorOf) ?? [];

      return from?.left === to?.left ? "beside" : "across";
    }
  );

  const lanes = drawnBeside(beside, anchorOf);

  const drawn = [
    ...WAYS_IN.flatMap((way) =>
      drawnOver(
        leading.filter(({ from }) => from === way),
        anchorOf,
        TURNS_AT[way]
      )
    ),
    ...drawnOver(across, anchorOf, TURNS_AT.device),
    ...lanes.drawn,
  ];

  return {
    dots: together(drawn.flatMap(({ dots }) => dots)),
    room: lanes.room,
    wires: drawn.map(({ wire }) => wire),
  };
};

const TRUNKS = {
  broken: [],
  known: ["known", "broken"],
  may: ["may"],
} satisfies Record<Look, readonly Look[]>;

/**
 * The `d` of all that looks one way in `wires`, so that the page draws one path for each look. Lines
 * that lie on one another share the stretch they have in common. A hundred dashed ones over the
 * whole height of a map are slow to paint. Only the end of a broken line looks broken.
 */
export const dOf = (wires: readonly Wire[], look: Look) => {
  const trunks: ReadonlySet<Look> = new Set(TRUNKS[look]);
  const own = wires.filter((wire) => wire.look === look);

  return [
    ...trunksOf(
      wires.flatMap((wire) =>
        trunks.has(wire.look) && !isFlat(wire.elbow) ? [wire.elbow] : []
      )
    ),
    ...own.map(({ elbow }) =>
      isFlat(elbow)
        ? `M${elbow.start} ${elbow.y1}H${elbow.end}`
        : branchOf(elbow)
    ),
  ].join("");
};
