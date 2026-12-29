import {
  BOX_HEAD,
  createKit,
  drawBlock,
  LANE_STEP,
  MOST_YARD,
  placeYard,
  range,
  sizedOf,
  SIZES,
  steps,
  sumOf,
  UNDER_HEAD,
  widestIn,
  ZONE_HEAD,
} from "@/lib/topology-boxes";
import type {
  Box,
  Form,
  Kit,
  Rect,
  Sized,
  Tile,
  Written,
} from "@/lib/topology-boxes";
import type { Laid } from "@/lib/topology-cells";
import type { Piece, Scene, Wire, Yard } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";

/** The coordinates a line may run at, within one machine or between the boxes. */
export interface Lanes {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
}

/** Where everything stands. */
export interface Layout {
  readonly boxes: readonly Box[];
  /** Which column each machine that is drawn whole stands in. */
  readonly columns: ReadonlyMap<string, number>;
  readonly form: Form;
  readonly height: number;
  /** By the box that has them, and by an empty name for those between the boxes. */
  readonly lanes: ReadonlyMap<string, Lanes>;
  readonly tiles: ReadonlyMap<string, Tile>;
  readonly width: number;
}

/** What says besides the scene where everything stands. */
export interface Arrangement {
  /** The layout this one takes over from, where it is arranged alike. */
  readonly before: Layout | null;
  /** How wide the words under an icon of a whole machine may be. */
  readonly cell: number;
  readonly cols: number;
  /** The machines with more lines than there is room for, which say so at the foot of their box. */
  readonly crowded: ReadonlySet<string>;
  readonly form: Form;
  /** The things of each machine that is drawn whole, in as many columns as were asked for. */
  readonly laid: ReadonlyMap<string, readonly Laid[]>;
  readonly measure: Measure;
  /** How many machines stand beside each other. */
  readonly perRow: number;
  /** The place in its row of each device and of each machine that is one icon. */
  readonly slots: ReadonlyMap<string, number>;
  /** The room there is, in px at the usual letter size. A phone's map is exactly this wide. */
  readonly width: number;
  readonly written: Written;
}

const NET_HEAD = 38;
const NET_FOOT = 22;

const NET_NOTES = [
  "Each of these can reach the others while both are online.",
  "These reach each other while online.",
] as const;

const NOTE_BESIDE = 160;
const NOTE_CLEAR = 12;
const TOP = 40;
const BESIDE_DEVICES = 52;
const DEVICE_ROOM = 96;
const MOST_DEVICE = 116;
const LEAST_TOP = 110;
const TOP_GAP = 24;
const TIGHT = 6;
const LEVELLED = 160;

const PASSAGE = 24;

const NET = "tailscale";

interface Placed {
  readonly bottom: number;
  readonly columns: ReadonlyMap<string, number>;
}

interface Column {
  readonly width: number;
  readonly x: number;
}

const columnsFor = (
  sized: readonly Sized[],
  { between, perRow, x }: { between: number; perRow: number; x: number }
) => {
  const most = Math.max(0, ...sized.map(({ width }) => width));

  const widths =
    sized.length > perRow
      ? range(perRow).map(() => most)
      : sized.map(({ width }) => width);

  return widths.map(
    (width, at) =>
      ({
        width,
        x: x + sumOf(widths.slice(0, at)) + between * at,
      }) satisfies Column
  );
};

const endOf = (columns: readonly Column[]) => {
  const last = columns.at(-1);

  return last === undefined ? 0 : last.x + last.width;
};

const placeColumns = (
  kit: Kit,
  sized: readonly Sized[],
  {
    before,
    columns,
    crowded,
    y,
  }: {
    before: ReadonlyMap<string, number>;
    columns: readonly Column[];
    crowded: Arrangement["crowded"];
    y: number;
  }
) => {
  const { between, under } = kit.size;

  const drawn: { bottom: number; grow?: (more: number) => void }[] =
    columns.map(() => ({ bottom: y }));

  const taken = new Map<string, number>();

  for (const each of sized) {
    const { id } = each.block;
    const bottoms = drawn.map(({ bottom }) => bottom);
    const shortest = bottoms.indexOf(Math.min(...bottoms));
    const had = before.get(id) ?? shortest;
    const at = had < columns.length ? had : shortest;
    const { width, x } = columns[at] ?? { width: each.width, x: 0 };
    const top = bottoms[at] ?? y;

    const { grow, height } = drawBlock(kit, each, {
      width,
      x,
      isCrowded: crowded.has(id),
      y: top,
    });

    grow(height);
    taken.set(id, at);
    drawn[at] = {
      bottom: top + height + under,
      grow: (more) => {
        grow(height + more);
      },
    };
    kit.lane("", [], steps(top + height + 8, 3));
  }

  const bottom = Math.max(y, ...drawn.map((each) => each.bottom));

  if (bottom - Math.min(...drawn.map((each) => each.bottom)) < LEVELLED) {
    for (const each of drawn) {
      each.grow?.(bottom - each.bottom);
    }
  }

  kit.lane("", [], steps(bottom - under + 8, 3));

  for (const { x } of columns.slice(1)) {
    kit.lane("", steps(x - between / 2 - 2 * LANE_STEP, 5), []);
  }

  return { bottom, columns: taken } satisfies Placed;
};

const widthOf = (
  tops: readonly Piece[],
  width: number,
  gap: number,
  most: number
) =>
  Math.min(most, Math.floor((width - gap * (tops.length - 1)) / tops.length));

const placeTops = (
  kit: Kit,
  tops: readonly { at: number; piece: Piece }[],
  { each, gap, width }: { each: number; gap: number; width: number }
) => {
  const row = tops.toSorted((a, b) => a.at - b.at);
  const pitch = each + gap;
  const last = row.length - 1;
  const xs: number[] = [];

  for (const [index, { at }] of row.entries()) {
    const least = index === 0 ? each / 2 : (xs[index - 1] ?? 0) + pitch;

    xs.push(Math.max(least, Math.min(at, width - each / 2)));
  }

  for (const index of range(row.length).toReversed()) {
    const most =
      index === last ? width - each / 2 : (xs[index + 1] ?? 0) - pitch;

    xs[index] = Math.min(xs[index] ?? 0, most);
  }

  for (const [index, { piece }] of row.entries()) {
    kit.put(piece, {
      centre: xs[index] ?? 0,
      parent: null,
      top: 0,
      width: each,
    });
  }
};

const inSlots = (
  pieces: readonly Piece[],
  slots: ReadonlyMap<string, number>,
  cols: number
) => {
  const places = pieces.map((piece, at) => ({
    piece,
    slot: slots.get(piece.id) ?? at,
  }));

  const rows = [
    ...new Set(places.map(({ slot }) => Math.floor(slot / cols))),
  ].toSorted((a, b) => a - b);

  return places.map(({ piece, slot }) => ({
    piece,
    column: slot % cols,
    row: rows.indexOf(Math.floor(slot / cols)),
  }));
};

const isIn = ({ block }: Sized) => block.isOnTailnet;

const wantedAt = (
  { boxes }: Kit,
  wires: readonly Wire[],
  { id, none }: { id: string; none: number }
) => {
  const xs = wires.flatMap(({ from, to }) => {
    const other = from === id ? to : from;
    const box = boxes.find((each) => each.id === other);

    return (from === id || to === id) && box !== undefined
      ? [box.x + box.width / 2]
      : [];
  });

  return xs.length === 0 ? none : sumOf(xs) / xs.length;
};

const footOf = ({ height, top }: Tile) => top + height;

const finished = (
  { boxes, lanes, tiles }: Kit,
  rest: Pick<Layout, "columns" | "form" | "height" | "width">
) =>
  ({
    ...rest,
    boxes,
    tiles,
    height: Math.ceil(
      Math.max(rest.height, ...[...tiles.values()].map(footOf))
    ),
    lanes: new Map(
      [...lanes].map(([region, { xs, ys }]) => [
        region,
        { xs: [...xs], ys: [...ys] },
      ])
    ),
    width: Math.ceil(rest.width),
  }) satisfies Layout;

const partsIn = ({ blocks, yards }: Scene, arrangement: Arrangement) => {
  const sized = blocks.map((block) =>
    sizedOf(block, arrangement.laid.get(block.id) ?? [], arrangement)
  );

  return {
    apart: sized.filter((each) => !isIn(each)),
    inside: sized.filter(isIn),
    yardApart: yards.find(({ isOnTailnet }) => !isOnTailnet),
    yardIn: yards.find(({ isOnTailnet }) => isOnTailnet),
  };
};

const netAt = (kit: Kit, { width, y }: Pick<Rect, "width" | "y">) => {
  const at = kit.box({
    width,
    y,
    height: 0,
    id: NET,
    kind: "net",
    name: "Tailscale",
    parent: null,
    reach: null,
    x: 0,
  });

  return {
    close: (height: number) => {
      kit.change(at, { height });
    },
    tell: (measure: Measure, centres: readonly number[]) => {
      const notes = NET_NOTES.map((text) => {
        const wide = measure(text, "cap");

        return {
          text,
          height: 16,
          width: wide,
          x: width - wide - 16,
          y: y + 12,
        };
      });

      const note = notes.find(
        ({ width: wide, x }) =>
          measure("Tailscale", "title") + wide + NOTE_BESIDE <= width &&
          centres.every(
            (centre) =>
              centre < x - NOTE_CLEAR || centre > x + wide + NOTE_CLEAR
          )
      );

      kit.change(at, { note: note ?? null });
    },
  };
};

const yardWidth = (
  { pieces }: Yard,
  { cell, most, room }: { cell: number; most: number; room: number },
  { boxPad, gapX }: Kit["size"]
) => {
  const cols = Math.min(
    pieces.length,
    most,
    Math.max(3, Math.floor(room / (cell + gapX)))
  );

  return Math.max(cols, 2) * (cell + gapX) + 2 * boxPad;
};

const placeDevices = (
  kit: Kit,
  devices: readonly Piece[],
  { slots, width, x, y }: { slots: Arrangement["slots"] } & Omit<Rect, "height">
) => {
  const cols = Math.max(1, Math.floor(width / DEVICE_ROOM));
  const pitch = Math.min(MOST_DEVICE, width / cols);

  return kit.lay("", inSlots(devices, slots, cols), {
    pitch,
    x,
    y,
    parent: NET,
    width: pitch - 8,
  });
};

const staged = (kit: Kit, scene: Scene, arrangement: Arrangement) => {
  const { devices, tops, wires, yards } = scene;
  const { before, crowded, measure, perRow, slots, width } = arrangement;
  const had = before?.columns ?? new Map<string, number>();
  const { size } = kit;
  const { apart, inside, yardApart, yardIn } = partsIn(scene, arrangement);
  const isMany = inside.length > 0;
  const hasNet = devices.length > 0 || isMany || yardIn !== undefined;
  const pad = hasNet ? size.netPad : 0;

  const cell = widestIn(
    yards.flatMap(({ pieces }) => pieces),
    size,
    measure
  );

  const deviceCell =
    devices.length === 0
      ? 0
      : Math.max(DEVICE_ROOM, widestIn(devices, size, measure)) + 8;

  const left = pad + deviceCell + (deviceCell === 0 ? 0 : BESIDE_DEVICES);

  const columns = columnsFor(inside, {
    perRow,
    between: size.between,
    x: left,
  });

  const others = columnsFor(apart, { perRow, between: size.between, x: 0 });

  const right = Math.max(
    left,
    endOf(columns),
    yardIn === undefined
      ? 0
      : left +
          yardWidth(
            yardIn,
            {
              cell,
              most: isMany ? 5 : MOST_YARD,
              room: width - left - pad - 2 * size.boxPad,
            },
            size
          )
  );

  const apartWidth =
    yardApart === undefined
      ? 0
      : yardWidth(
          yardApart,
          {
            cell,
            most: MOST_YARD,
            room: width - 2 * size.boxPad - PASSAGE,
          },
          size
        );

  const total = Math.max(
    hasNet ? right + pad : 0,
    others.length === 0 ? 0 : endOf(others) + PASSAGE,
    yardApart === undefined ? 0 : apartWidth + PASSAGE,
    tops.length * LEAST_TOP
  );

  const each = widthOf(tops, total, TOP_GAP, size.actor);
  const topsTall = kit.tallOf(tops, each);
  const topEnd = topsTall + TOP;

  kit.lane("", [], steps(topsTall + 12, 3));

  const yardAt = (yard: Yard, at: Omit<Rect, "height">) =>
    placeYard(kit, yard, {
      ...at,
      cell,
      cells: (cols) => inSlots(yard.pieces, slots, cols),
      most: MOST_YARD,
    });

  const placeNet = () => {
    const net = netAt(kit, { width: total, y: topEnd });
    const top = topEnd + NET_HEAD + 34;

    kit.lane(
      "",
      [
        ...steps(pad / 2 - LANE_STEP / 2, 2),
        ...steps(total - pad / 2 - LANE_STEP / 2, 2),
      ],
      steps(top - 26, 3)
    );

    const from = top + BOX_HEAD + UNDER_HEAD + ZONE_HEAD + UNDER_HEAD;

    const deviceFoot =
      devices.length === 0
        ? 0
        : from +
          kit.lay("", inSlots(devices, slots, 1), {
            parent: NET,
            pitch: deviceCell,
            width: deviceCell,
            x: pad,
            y: from,
          });

    if (devices.length > 0) {
      kit.lane("", steps(pad + deviceCell + 12, 4), []);
    }

    const placed = placeColumns(kit, inside, {
      columns,
      crowded,
      before: had,
      y: top,
    });

    const boxFoot =
      yardIn === undefined
        ? placed.bottom - (isMany ? size.under : 0)
        : placed.bottom +
          yardAt(yardIn, { width: right - left, x: left, y: placed.bottom });

    const bottom = Math.max(boxFoot, deviceFoot) + NET_FOOT;

    net.close(bottom - topEnd);

    return { bottom, columns: placed.columns, tell: net.tell };
  };

  const net = hasNet
    ? placeNet()
    : {
        bottom: topEnd - size.between,
        columns: new Map<string, number>(),
        tell: () => null,
      };

  const under = net.bottom + size.between;

  kit.lane(
    "",
    steps(total - PASSAGE + LANE_STEP / 2, 3),
    steps(net.bottom + size.between / 2 - LANE_STEP, 3)
  );

  const rest = placeColumns(kit, apart, {
    crowded,
    before: had,
    columns: others,
    y: under,
  });

  const restFoot =
    yardApart === undefined
      ? rest.bottom - size.under
      : rest.bottom +
        yardAt(yardApart, { width: apartWidth, x: 0, y: rest.bottom });

  const stood = before?.width === Math.ceil(total) ? before.tiles : null;

  placeTops(
    kit,
    tops.map((piece, at) => ({
      at:
        stood?.get(piece.id)?.centre ??
        (piece.id === "internet"
          ? (left + right) / 2
          : wantedAt(kit, wires, { id: piece.id, none: total }) - 40 + at),
      piece,
    })),
    { each, gap: TOP_GAP, width: total }
  );

  net.tell(
    measure,
    tops.map(({ id }) => kit.tiles.get(id)?.centre ?? 0)
  );

  return finished(kit, {
    columns: new Map([...net.columns, ...rest.columns]),
    form: "stage",
    height:
      apart.length === 0 && yardApart === undefined ? net.bottom : restFoot,
    width: total,
  });
};

const stacked = (kit: Kit, scene: Scene, arrangement: Arrangement) => {
  const { devices, tops, yards } = scene;
  const { crowded, measure, slots, width } = arrangement;
  const { size } = kit;
  const { apart, inside, yardApart, yardIn } = partsIn(scene, arrangement);

  const hasNet =
    devices.length > 0 || inside.length > 0 || yardIn !== undefined;

  const cell = widestIn(
    yards.flatMap(({ pieces }) => pieces),
    size,
    measure
  );

  const each = widthOf(tops, width, TIGHT, size.actor);
  const topsTall = kit.tallOf(tops, each);

  kit.lane("", [], steps(topsTall + 12, 3));

  placeTops(
    kit,
    tops.map((piece, at) => ({
      at: piece.id === "internet" ? each / 2 : width - each / 2 + at,
      piece,
    })),
    { each, width, gap: TIGHT }
  );

  const placeAll = (
    sized: readonly Sized[],
    yard: Yard | undefined,
    { width: wide, x, y }: Omit<Rect, "height">
  ) => {
    const { bottom } = placeColumns(kit, sized, {
      before: new Map(),
      columns: [{ width: wide, x }],
      crowded,
      y,
    });

    return yard === undefined
      ? bottom
      : bottom +
          size.under +
          placeYard(kit, yard, {
            cell,
            x,
            cells: (cols) => inSlots(yard.pieces, slots, cols),
            most: 3,
            width: wide,
            y: bottom,
          });
  };

  const placeNet = (y: number) => {
    const net = netAt(kit, { width, y });
    const from = y + NET_HEAD + 24;
    const pad = size.netPad;

    kit.lane("", [...steps(8, 2), ...steps(width - 16, 2)], [from - 12]);

    const top =
      devices.length === 0
        ? from
        : from +
          26 +
          placeDevices(kit, devices, {
            slots,
            width: width - 2 * pad - 12,
            x: pad + 6,
            y: from,
          });

    kit.lane("", [], [top - 16, top - 8]);

    const foot = placeAll(inside, yardIn, {
      width: width - 2 * pad,
      x: pad,
      y: top,
    });

    const bottom = foot - size.under + 18;

    net.close(bottom - y);

    return bottom;
  };

  const top = topsTall + TOP;
  const net = hasNet ? placeNet(top) : top - size.between;

  kit.lane(
    "",
    steps(width - PASSAGE + LANE_STEP / 2, 3),
    steps(net + size.between / 2 - LANE_STEP / 2, 2)
  );

  const foot = placeAll(apart, yardApart, {
    width: width - PASSAGE,
    x: 0,
    y: net + size.between,
  });

  return finished(kit, {
    columns: new Map(),
    form: "phone",
    height:
      apart.length === 0 && yardApart === undefined ? net : foot - size.under,
    width,
  });
};

/** Where everything of `scene` stands when it is arranged as asked. */
export const layoutOf = (scene: Scene, arrangement: Arrangement) => {
  const kit = createKit(arrangement);

  return arrangement.form === "phone"
    ? stacked(kit, scene, arrangement)
    : staged(kit, scene, arrangement);
};

/** How wide the words under the icons of the whole machines are. */
export const cellIn = (
  { blocks }: Pick<Scene, "blocks">,
  { form, measure }: Pick<Arrangement, "form" | "measure">
) =>
  widestIn(
    blocks.flatMap(({ zones }) => zones.flatMap(({ parts }) => parts)),
    SIZES[form],
    measure
  );
