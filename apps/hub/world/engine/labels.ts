import { clamp, mixed } from "@/world/engine/motion";

/** A point of the page, in pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A part of the page, in pixels. */
export interface Area {
  readonly h: number;
  readonly w: number;
  readonly x: number;
  readonly y: number;
}

/** The corners of something as it is seen, in their order round it. */
export type Outline = readonly Point[];

/** Something a label had better not cover. The more it weighs, the further the label goes round it. */
export interface Weight extends Area {
  readonly weight: number;
}

/** Where a label can stand: over a point of its place, or under where that is at its foot. */
export interface Perch {
  readonly isFoot: boolean;
  readonly x: number;
  readonly y: number;
}

/** A label as it is placed: which perch it has, and how far from there its middle and its top are. */
export interface Stood {
  readonly at: number;
  readonly dx: number;
  readonly dy: number;
}

export interface Tag {
  /** What its line had better not cross, though the label itself may lie over it. */
  readonly across: readonly Outline[];
  /** What it keeps clear of besides what all labels do. */
  readonly clear: readonly Weight[];
  readonly h: number;
  readonly had: Stood | null;
  readonly id: string;
  /** Whether somebody there waits, so that it has its label however full the view is. */
  readonly isCalling: boolean;
  /** Whether it goes without its label when the view is full, since its sign says the same. */
  readonly isSpare: boolean;
  readonly perches: readonly Perch[];
  readonly w: number;
}

const UPS = [14, 24, 36, 52, 74, 100, 130, 165];
const SIDES = [0, -0.3, 0.3, -0.62, 0.62, -1, 1, -1.5, 1.5];
const ALONG = [0.1, 0.3, 0.5, 0.7, 0.9];
const EDGE = 12;
const UPRIGHT = 0.5;

const PRICE = {
  across: 800,
  before: 250,
  far: 1.1,
  label: 8,
  line: 8,
  out: 2000,
  perch: 5,
  side: 34,
  slant: 50,
  stays: 26,
};

const SOMEBODY = 2;
const TOO_MUCH = 4000;
const SPARE_MOST = 150;

const mostFor = ({ isCalling, isSpare }: Tag) => {
  if (isCalling) {
    return Number.POSITIVE_INFINITY;
  }

  return isSpare ? SPARE_MOST : TOO_MUCH;
};

const overlap = (one: Area, other: Area, gap: number) =>
  Math.max(
    0,
    Math.min(one.x + one.w, other.x + other.w) - Math.max(one.x, other.x) + gap
  ) *
  Math.max(
    0,
    Math.min(one.y + one.h, other.y + other.h) - Math.max(one.y, other.y) + gap
  );

const isOver = ({ h, w, x, y }: Area, px: number, py: number) =>
  px > x && px < x + w && py > y && py < y + h;

const isInside = (outline: Outline, x: number, y: number) =>
  outline.every((one, at) => {
    const next = outline[at + 1] ?? outline[0] ?? one;

    return (next.x - one.x) * (y - one.y) >= (next.y - one.y) * (x - one.x);
  });

const outside = (area: Area, room: Area) =>
  Math.max(0, room.x - area.x) +
  Math.max(0, area.x + area.w - room.x - room.w) +
  Math.max(0, room.y - area.y) +
  Math.max(0, area.y + area.h - room.y - room.h);

const lineFrom = ({ h, w, x, y }: Area, perch: Perch) => ({
  x: clamp(perch.x, x + EDGE, x + w - EDGE),
  y: perch.isFoot ? y : y + h,
});

const lineCost = (
  area: Area,
  perch: Perch,
  across: readonly Outline[],
  weights: readonly Weight[]
) => {
  const from = lineFrom(area, perch);
  let cost = 0;

  for (const part of ALONG) {
    const x = mixed(perch.x, from.x, part);
    const y = mixed(perch.y, from.y, part);

    for (const each of weights) {
      if (isOver(each, x, y)) {
        cost +=
          each.weight > SOMEBODY
            ? PRICE.before
            : PRICE.line * Math.min(4, each.weight * 4);
      }
    }

    if (across.some((each) => isInside(each, x, y))) {
      cost += PRICE.across;
    }
  }

  return cost;
};

const areaOf = ({ h, w }: Tag, { x, y }: Perch, { dx, dy }: Stood) =>
  ({ h, w, x: x + dx - w / 2, y: y + dy }) satisfies Area;

const isSame = (one: Stood | null, other: Stood) =>
  one !== null &&
  one.at === other.at &&
  one.dx === other.dx &&
  one.dy === other.dy;

const waysOf = ({ h, perches, w }: Tag) =>
  perches.flatMap((perch, at) =>
    UPS.flatMap((up) =>
      SIDES.map((side) => ({
        perch,
        price:
          up * PRICE.far +
          Math.abs(side) * PRICE.side +
          Math.max(0, Math.abs(side) - UPRIGHT) * PRICE.slant +
          at * PRICE.perch,
        stood: { at, dx: side * w, dy: perch.isFoot ? up : -up - h },
      }))
    )
  );

const kept = ({ w }: Tag, perch: Perch, { x, w: wide }: Area, dx: number) =>
  clamp(dx, x + w / 2 - perch.x, x + wide - w / 2 - perch.x);

const placed = (
  tag: Tag,
  room: Area,
  weights: readonly Weight[],
  others: readonly Area[]
) => {
  let best: { area: Area; cost: number; stood: Stood } | null = null;

  for (const { perch, price, stood: way } of waysOf(tag)) {
    const stood = { ...way, dx: kept(tag, perch, room, way.dx) };
    const area = areaOf(tag, perch, stood);
    let cost = price + outside(area, room) * PRICE.out;

    cost -= isSame(tag.had, stood) ? PRICE.stays : 0;

    for (const other of others) {
      cost += overlap(area, other, 6) * PRICE.label;
    }

    for (const weight of weights) {
      cost += overlap(area, weight, 2) * weight.weight;
    }

    if (best === null || cost < best.cost) {
      cost += lineCost(area, perch, tag.across, weights);
    }

    if (best === null || cost < best.cost) {
      best = { area, cost, stood };
    }
  }

  return best;
};

/**
 * Finds a place in `room` for each label, the first of `tags` first, where it covers as little as it
 * can of the others and of `weights`. One that lies well stays where it is, and one with no room at
 * all has none, unless it calls.
 */
export const labelsIn = (
  tags: readonly Tag[],
  room: Area,
  weights: readonly Weight[]
) => {
  const stood = new Map<string, Stood | null>();
  const others: Area[] = [];

  for (const tag of tags) {
    const isSeen = tag.perches.some(({ x, y }) =>
      isOver(
        { h: room.h + 70, w: room.w + 60, x: room.x - 30, y: room.y - 10 },
        x,
        y
      )
    );

    const best = isSeen
      ? placed(tag, room, [...weights, ...tag.clear], others)
      : null;

    if (best === null || best.cost > mostFor(tag)) {
      stood.set(tag.id, null);
    } else {
      stood.set(tag.id, best.stood);
      others.push(best.area);
    }
  }

  return stood;
};

interface Parts {
  readonly dot: Element | null;
  drawn: string;
  dx: number;
  dy: number;
  readonly h: number;
  isNew: boolean;
  readonly label: HTMLElement;
  readonly line: Element | null;
  stood: Stood | null;
  readonly w: number;
}

const FOLLOWS = 12;

const attributes = (
  element: Element | null,
  values: Readonly<Record<string, number>>
) => {
  for (const [name, value] of Object.entries(values)) {
    element?.setAttribute(name, value.toFixed(1));
  }
};

/**
 * The labels in `holder`, which the page draws: each has the id of its place as `data-place`, and its
 * line and its dot have it as `data-line` and `data-dot`.
 *
 * `read` looks at which are there now and how large each is, and `place` puts each where `stood` has
 * it. One that has no place is out of sight, but not out of reach. A label with `data-spare` says
 * nothing that the world does not say as well, and one with `data-calls` that somebody waits there.
 */
export const createLabels = (holder: HTMLElement) => {
  let tags = new Map<string, Parts>();

  const part = (name: string, id: string) =>
    holder.querySelector(`[data-${name}="${CSS.escape(id)}"]`);

  return {
    ids: () => [...tags.keys()],
    move: (id: string, perches: readonly Perch[], dt: number) => {
      const tag = tags.get(id);
      const at = perches[tag?.stood?.at ?? 0];

      if (tag === undefined || at === undefined) {
        return;
      }

      const { dot, h, label, line, stood, w } = tag;
      const { dx, dy } = stood ?? { dx: 0, dy: -h };
      const follows = tag.isNew ? 1 : 1 - Math.exp(-dt * FOLLOWS);

      tag.isNew = false;
      tag.dx += (dx - tag.dx) * follows;
      tag.dy += (dy - tag.dy) * follows;

      const x = Math.round(at.x + tag.dx - w / 2);
      const y = Math.round(at.y + tag.dy);
      const from = lineFrom({ h, w, x, y }, at);
      const drawn = [x, y, at.x.toFixed(1), at.y.toFixed(1)].join(" ");

      if (tag.drawn === drawn) {
        return;
      }

      tag.drawn = drawn;

      label.style.translate = `${x}px ${y}px`;
      attributes(line, {
        x1: from.x,
        x2: at.x,
        y1: from.y,
        y2: at.y,
      });
      attributes(dot, { cx: at.x, cy: at.y });
    },
    place: (stood: ReadonlyMap<string, Stood | null>) => {
      for (const [id, tag] of tags) {
        const now = stood.get(id) ?? null;

        tag.isNew ||= tag.stood === null || tag.stood.at !== now?.at;
        tag.stood = now;

        for (const element of [tag.label, tag.line, tag.dot]) {
          element?.toggleAttribute("data-off", now === null);
        }
      }
    },
    read: () => {
      const had = tags;

      tags = new Map(
        [...holder.querySelectorAll<HTMLElement>("[data-place]")].map(
          (label) => {
            const id = label.dataset.place ?? "";
            const was = had.get(id);

            const parts = {
              label,
              dot: part("dot", id),
              drawn: "",
              dx: was?.dx ?? 0,
              dy: was?.dy ?? 0,
              h: label.offsetHeight,
              isNew: was === undefined,
              line: part("line", id),
              stood: was?.stood ?? null,
              w: label.offsetWidth,
            } satisfies Parts;

            return [id, parts];
          }
        )
      );
    },
    show: (isShown: boolean) => {
      holder.toggleAttribute("data-away", !isShown);
    },
    sizeOf: (id: string) => {
      const tag = tags.get(id);

      return tag === undefined
        ? null
        : {
            h: tag.h,
            had: tag.stood,
            isCalling: tag.label.dataset.calls !== undefined,
            isSpare: tag.label.dataset.spare !== undefined,
            w: tag.w,
          };
    },
  };
};
