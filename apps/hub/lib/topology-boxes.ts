import type { Reach } from "@/lib/reach";
import type { Laid } from "@/lib/topology-cells";
import { ZONE_LABEL, zoneIdOf } from "@/lib/topology-scene";
import type { Block, Cap, Piece, Yard } from "@/lib/topology-scene";
import { cutTo, linesOf } from "@/lib/topology-text";
import type { Measure } from "@/lib/topology-text";

/** How the map stands in the room it has: on a stage that moves, or stacked in the page of a phone. */
export type Form = "phone" | "stage";

/** A part of the map, in px at the usual letter size. */
export interface Rect {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

/** One icon with the words beneath it. */
export interface Tile {
  /** The lines of words that stand beneath its name whatever its state is. */
  readonly caps: readonly Pick<Cap, "face" | "text">[];
  /** The middle of the icon, from the left. */
  readonly centre: number;
  readonly height: number;
  readonly id: string;
  /** Whether some of its words are longer than the room they have. */
  readonly isCut: boolean;
  /** Its name, line by line. */
  readonly lines: readonly string[];
  readonly name: string;
  /** The box it stands in, or null outside every box. */
  readonly parent: string | null;
  /** How many lines it keeps under its name. */
  readonly room: number;
  readonly top: number;
  /** The room its words have. Nothing else on the map comes into it. */
  readonly width: number;
}

// WARNING: app/topology.css draws the parts of the map this large.
/** How large an icon is. */
export const ICON = 48;

/** How large the corner of each kind of box is. */
export const TAB = { block: 36, net: 36, yard: 36, zone: 28 } as const;

/** How wide the words may be that say how a machine stands, at the end of its name. */
export const STATE_ROOM = 132;

/** A box of the map with its name in its corner. */
export interface Box extends Rect {
  /** What stands after its name, or null where there is no room. */
  readonly about: string | null;
  /** How wide its name and what stands after it may be. */
  readonly free: number;
  readonly id: string;
  readonly kind: keyof typeof TAB;
  /** Its name, cut to the room it has. */
  readonly name: string;
  /**
   * Where the words stand that say what is not known, and those words. They are empty where the room
   * is only for how many lines the box does not show.
   */
  readonly note: (Rect & { readonly text: string }) | null;
  readonly parent: string | null;
  readonly reach: Reach | null;
}

const STAGE = {
  actor: 150,
  between: 52,
  boxPad: 14,
  gapX: 20,
  gapY: 20,
  least: 90,
  most: 128,
  netPad: 28,
  under: 36,
  zonePad: 14,
};

const PHONE = {
  ...STAGE,
  actor: 116,
  between: 20,
  boxPad: 10,
  gapX: 6,
  gapY: 18,
  least: 80,
  most: 110,
  netPad: 24,
  under: 24,
  zonePad: 6,
};

export const SIZES = {
  phone: PHONE,
  stage: STAGE,
} satisfies Record<Form, typeof STAGE>;

/** How far apart the lanes are that run beside each other. */
export const LANE_STEP = 8;
export const BOX_HEAD = 38;
export const UNDER_HEAD = 10;
export const ZONE_HEAD = 32;

/** The most machines beside each other that are one icon each. */
export const MOST_YARD = 8;

const NAME_GAP = 8;
const NAME_LINE = 18;
const CAP_LINE = 16;
const ZONE_GAP = 12;
const ZONE_FOOT = 14;
const NOTE_LINE = 26;
const EMPTY = 60;
const LEAST_WORDS = 96;
const NAME_AFTER_TAB = 10;
const LEAST_BOX = 220;
const MOST_TITLE = 420;
const MOST_CROWD = 10;
const YARD_HEAD = BOX_HEAD + 20;
const PHONE_COLUMNS = 3;

export const range = (count: number) =>
  Array.from({ length: count }, (_, at) => at);

/** `count` lanes from `first` on. */
export const steps = (first: number, count: number) =>
  range(count).map((at) => first + at * LANE_STEP);

export const sumOf = (numbers: readonly number[]) =>
  numbers.reduce((sum, each) => sum + each, 0);

const capLinesOf = (
  { caps }: Pick<Piece, "caps">,
  width: number,
  measure: Measure
) =>
  caps.flatMap(({ face, isDomain, text }) => {
    const dot = text.indexOf(".") + 1;

    const parts =
      isDomain && dot > 0 && measure(text, face) > width
        ? [text.slice(0, dot), text.slice(dot)]
        : [text];

    return parts.map((part) => ({ face, text: part }));
  });

const wordsOf = (piece: Piece, width: number, measure: Measure) => {
  const lines = linesOf(piece.name, width, "name", measure);
  const caps = capLinesOf(piece, width, measure);
  const isLong = measure(piece.longest ?? "", "cap") > width;
  const room = caps.length + piece.room - piece.caps.length + Number(isLong);

  return {
    caps,
    lines,
    room,
    height: ICON + NAME_GAP + lines.length * NAME_LINE + room * CAP_LINE,
    isCut:
      caps.some(({ face, text }) => measure(text, face) > width) ||
      lines.some((line) => measure(line, "name") > width),
    width:
      room > caps.length
        ? width
        : Math.min(
            width,
            Math.max(
              LEAST_WORDS,
              ...lines.map((line) => measure(line, "name")),
              ...caps.map(({ face, text }) => measure(text, face))
            )
          ),
  };
};

/** How the words of each piece stand under its icon, worked out once for each width they are given. */
export const writtenBy = (measure: Measure) => {
  const known = new WeakMap<Piece, Map<number, ReturnType<typeof wordsOf>>>();

  return (piece: Piece, width: number) => {
    const by =
      known.get(piece) ?? new Map<number, ReturnType<typeof wordsOf>>();

    const words = by.get(width) ?? wordsOf(piece, width, measure);

    known.set(piece, by.set(width, words));

    return words;
  };
};

export type Written = ReturnType<typeof writtenBy>;

/** How wide the words of `pieces` have to be for most of them to be read whole. */
export const widestIn = (
  pieces: readonly Piece[],
  { least, most }: typeof STAGE,
  measure: Measure
) => {
  let widest = least;

  for (const { caps, name } of pieces) {
    for (const word of name.split(/\s/u)) {
      widest = Math.max(widest, measure(word, "name"));
    }

    for (const { face, text } of caps) {
      widest = Math.max(widest, measure(text, face));
    }
  }

  return Math.min(most, widest);
};

const titleNeed = ({ about, name }: Block, measure: Measure) =>
  Math.min(
    MOST_TITLE,
    TAB.block +
      NAME_AFTER_TAB +
      measure(name, "title") +
      (about === null ? 0 : NAME_GAP + measure(about, "cap")) +
      NAME_GAP * 2 +
      STATE_ROOM
  );

const crowdOf = ({ zones }: Pick<Block, "zones">) => {
  const parts = zones.flatMap((zone) => zone.parts);
  const used = new Set(parts.flatMap(({ uses }) => uses));
  const users = parts.filter(({ uses }) => uses.length > 0);

  return Math.max(0, Math.min(used.size, users.length, MOST_CROWD) - 2);
};

/** A machine and how wide its box is. */
export interface Sized {
  readonly block: Block;
  readonly cols: number;
  readonly laid: readonly Laid[];
  readonly width: number;
}

interface Asked {
  readonly cell: number;
  readonly cols: number;
  readonly form: Form;
  readonly measure: Measure;
}

export const sizedOf = (
  block: Block,
  laid: readonly Laid[],
  { cell, cols, form, measure }: Asked
) => {
  const { boxPad, gapX, zonePad } = SIZES[form];
  const isPhone = form === "phone";

  const used = Math.max(
    isPhone ? Math.min(cols, PHONE_COLUMNS) : 1,
    ...laid.flatMap(({ cells }) => cells.map(({ column }) => column + 1))
  );

  return {
    block,
    laid,
    cols: used,
    width: Math.max(
      used * (cell + gapX) + 2 * (zonePad + boxPad),
      isPhone ? 0 : titleNeed(block, measure),
      LEAST_BOX
    ),
  } satisfies Sized;
};

interface Spot {
  readonly column: number;
  readonly piece: Piece;
  readonly row: number;
}

/** Puts icons and boxes on the map and keeps where they stand. */
export const createKit = ({
  form,
  measure,
  written,
}: Pick<Asked, "form" | "measure"> & { written: Written }) => {
  const size = SIZES[form];
  const tiles = new Map<string, Tile>();
  const boxes: Box[] = [];
  const lanes = new Map<string, { xs: Set<number>; ys: Set<number> }>();

  const lane = (
    region: string,
    xs: readonly number[],
    ys: readonly number[]
  ) => {
    const own = lanes.get(region) ?? { xs: new Set(), ys: new Set() };

    lanes.set(region, own);

    for (const x of xs) {
      own.xs.add(Math.round(x));
    }

    for (const y of ys) {
      own.ys.add(Math.round(y));
    }
  };

  const put = (
    piece: Piece,
    at: { centre: number; parent: string | null; top: number; width: number }
  ) => {
    const tile = {
      ...written(piece, Math.floor(at.width)),
      centre: Math.round(at.centre),
      id: piece.id,
      name: piece.name,
      parent: at.parent,
      top: Math.round(at.top),
    } satisfies Tile;

    tiles.set(piece.id, tile);

    return tile.height;
  };

  const box = (
    made: Omit<Box, "about" | "free" | "name" | "note"> & {
      about?: string | null;
      name: string;
    },
    kept = 0
  ) => {
    const face = made.kind === "zone" ? "zone" : "title";
    const free = made.width - TAB[made.kind] - NAME_AFTER_TAB * 2 - kept;
    const name = cutTo(made.name, free, face, measure);
    const about = made.about ?? null;

    const isRoom =
      about !== null &&
      name === made.name &&
      measure(name, face) + NAME_GAP + measure(about, "cap") <= free;

    boxes.push({
      ...made,
      free,
      name,
      about: isRoom ? about : null,
      note: null,
    });

    return boxes.length - 1;
  };

  const change = (at: number, over: Partial<Box>) => {
    const had = boxes[at];

    if (had !== undefined) {
      boxes[at] = { ...had, ...over };
    }
  };

  const lay = (
    region: string,
    spots: readonly Spot[],
    at: { parent: string; pitch: number; width: number; x: number; y: number }
  ) => {
    const rows = Map.groupBy(spots, ({ row }) => row);
    let top = at.y;

    for (const row of [...rows.keys()].toSorted((a, b) => a - b)) {
      let tall = 0;

      lane(region, [], [top - size.gapY / 2, top - size.gapY / 2 + 6]);

      for (const { column, piece } of rows.get(row) ?? []) {
        tall = Math.max(
          tall,
          put(piece, {
            top,
            centre: at.x + at.pitch * (column + 0.5),
            parent: at.parent,
            width: at.width,
          })
        );
      }

      top += tall + size.gapY;
    }

    return Math.max(0, top - at.y - size.gapY);
  };

  return {
    box,
    boxes,
    change,
    form,
    lane,
    lanes,
    lay,
    measure,
    put,
    size,
    tiles,
    tallOf: (pieces: readonly Piece[], width: number) =>
      Math.max(0, ...pieces.map((piece) => written(piece, width).height)),
  };
};

export type Kit = ReturnType<typeof createKit>;

const gapLanes = (x: number, pitch: number, cols: number, width: number) =>
  range(cols + 1).flatMap((at) => {
    const middle = x + at * pitch;
    const isWide = (pitch - width) / 2 >= 18;

    return isWide ? steps(middle - 12, 4) : steps(middle - 4, 2);
  });

/** The icon that stands for `count` things that are not shown, or that hides them again. */
export const foldPiece = (id: string, count: number) =>
  ({
    id,
    caps: [],
    name: count === 0 ? "Show fewer" : `${count} more`,
    room: 1,
  }) satisfies Piece;

const footOf = ({
  hasNote,
  isEmpty,
}: {
  hasNote: boolean;
  isEmpty: boolean;
}) => {
  if (isEmpty) {
    return EMPTY;
  }

  return hasNote ? NOTE_LINE : 0;
};

/** Draws the box of a machine with its zones, and says how tall it is and how it grows. */
export const drawBlock = (
  kit: Kit,
  { block, cols, laid }: Sized,
  at: Omit<Rect, "height"> & { isCrowded: boolean }
) => {
  const { measure, size } = kit;
  const { id } = block;
  const inner = at.width - 2 * size.boxPad;
  const pitch = (inner - 2 * size.zonePad) / cols;
  const width = Math.min(size.most, pitch - size.gapX);
  const x = at.x + size.boxPad;

  const pieces = new Map<string, Piece>(
    block.zones.flatMap(({ parts }) =>
      parts.map((part) => [part.id, part] as const)
    )
  );

  const own = kit.box(
    {
      id,
      about: block.about,
      height: 0,
      kind: "block",
      name: block.name,
      parent: block.isOnTailnet ? "tailscale" : null,
      reach: null,
      width: at.width,
      x: at.x,
      y: at.y,
    },
    STATE_ROOM + NAME_GAP
  );

  let y = at.y + BOX_HEAD + UNDER_HEAD;
  let last = { at: -1, y };

  for (const { cells, hidden, zone } of laid) {
    const zoneId = zoneIdOf(id, zone.reach);
    const isUnder = zone.reach === "machine" && laid.length > 1;
    const crowd = isUnder ? crowdOf(block) : 0;
    const from = y + ZONE_HEAD + UNDER_HEAD + crowd * LANE_STEP;

    const zoneBox = kit.box({
      height: 0,
      id: zoneId,
      kind: "zone",
      name: ZONE_LABEL[zone.reach],
      parent: id,
      reach: zone.reach,
      width: inner,
      x,
      y,
    });

    const tall = kit.lay(
      id,
      cells.map(({ column, id: part, row }) => ({
        column,
        row,
        piece: pieces.get(part) ?? foldPiece(part, hidden.length),
      })),
      { pitch, width, parent: zoneId, x: x + size.zonePad, y: from }
    );

    const height = from - y + tall + ZONE_FOOT;

    kit.change(zoneBox, { height });
    kit.lane(id, gapLanes(x + size.zonePad, pitch, cols, width), [
      y - ZONE_GAP / 2,
      y + height - ZONE_FOOT / 2,
      ...steps(from - size.gapY / 2 - crowd * LANE_STEP, crowd),
    ]);
    last = { at: zoneBox, y };
    y += height + ZONE_GAP;
  }

  const words = block.note ?? "";
  const hasNote = at.isCrowded || block.note !== null;
  const isEmpty = laid.length === 0;
  const foot = footOf({ hasNote, isEmpty });
  const height = y - at.y - ZONE_GAP + size.boxPad + foot;

  kit.lane(
    id,
    [at.x + size.boxPad / 2, at.x + at.width - size.boxPad / 2],
    [at.y + BOX_HEAD + UNDER_HEAD / 2]
  );

  const noteAt = (tall: number) => {
    const text = cutTo(words, inner - 4, "cap", measure);

    return {
      text,
      height: CAP_LINE,
      width: at.isCrowded ? inner - 4 : measure(text, "cap"),
      x: x + 2,
      y: isEmpty
        ? at.y + BOX_HEAD + UNDER_HEAD * 2
        : at.y + tall - size.boxPad - CAP_LINE + 2,
    };
  };

  return {
    grow: (tall: number) => {
      kit.change(last.at, {
        height: at.y + tall - size.boxPad - foot - last.y,
      });
      kit.change(own, {
        height: tall,
        note: hasNote ? noteAt(tall) : null,
      });
    },
    height,
  };
};

/** Draws the box of the machines that are one icon each, and says how tall it is. */
export const placeYard = (
  kit: Kit,
  yard: Yard,
  {
    cell,
    cells,
    most,
    width,
    x,
    y,
  }: Omit<Rect, "height"> & {
    cell: number;
    cells: (cols: number) => readonly Spot[];
    most: number;
  }
) => {
  const { boxPad, gapX } = kit.size;
  const inner = width - 2 * boxPad;

  const cols = Math.max(1, Math.min(most, Math.floor(inner / (cell + gapX))));
  const pitch = inner / cols;
  const words = Math.min(cell, pitch - 8);

  const own = kit.box({
    height: 0,
    id: yard.id,
    kind: "yard",
    name: yard.name,
    parent: yard.isOnTailnet ? "tailscale" : null,
    reach: null,
    width,
    x,
    y,
  });

  const tall = kit.lay(yard.id, cells(cols), {
    pitch,
    parent: yard.id,
    width: words,
    x: x + boxPad,
    y: y + YARD_HEAD,
  });

  const height = YARD_HEAD + tall + boxPad;

  kit.change(own, { height });
  kit.lane(yard.id, gapLanes(x + boxPad, pitch, cols, words), [
    y + BOX_HEAD + 4,
    y + BOX_HEAD + 4 + LANE_STEP,
    y + height - boxPad / 2,
  ]);

  return height;
};
