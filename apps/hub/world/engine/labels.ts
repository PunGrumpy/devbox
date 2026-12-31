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
  /** Whether the world says its name where one can read it. It stands at an end of that sign then. */
  readonly isSigned: boolean;
  /** Whether it goes without its label when the view is full, since its sign says the same. */
  readonly isSpare: boolean;
  readonly perches: readonly Perch[];
  readonly w: number;
}

/** What the labels of a world have to stand by. */
export interface Ground {
  /**
   * What they had better stand outside of: the world as it is seen, or what of it a person went to. Null
   * where there is no room to be choosy, so that each stands as near to its place as it can.
   */
  readonly outline: Outline | null;
  readonly room: Area;
  readonly weights: readonly Weight[];
}

const UPS = [14, 24, 36, 52, 74, 100, 130, 165, 205, 250, 300, 360];
const SIDES = [0, -0.3, 0.3, -0.62, 0.62, -1, 1, -1.5, 1.5];
const ALONG = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95];
const TOUCHED = [0, 0.5, 1];

const BESIDE = [
  [0.5, 0],
  [0.5, 0.5],
  [0.5, -0.5],
  [0, 1],
] as const;

const GAP = 4;
const CORNER = 4;
const DOT = 6;
const NEAR_BY = 52;
const EDGE = 12;
const UPRIGHT = 0.5;

const PRICE = {
  across: 1100,
  before: 125,
  crossed: 300,
  far: 1.1,
  further: 0.3,
  label: 8,
  line: 16,
  met: 300,
  out: 2000,
  over: 240,
  perch: 5,
  side: 34,
  slant: 50,
  stays: 26,
  through: 0.5,
};

const SOMEBODY = 2;
const TOO_MUCH = 300;
const YIELDS = 120;
const SPARE_MOST = 150;
const POOR = 200;

const mostFor = ({ isCalling, isSpare }: Tag) => {
  if (isCalling) {
    return Number.POSITIVE_INFINITY;
  }

  return isSpare ? SPARE_MOST : TOO_MUCH;
};

const overlap = (one: Area, other: Area, gap: number) => {
  const across =
    Math.min(one.x + one.w, other.x + other.w) - Math.max(one.x, other.x) + gap;

  if (across <= 0) {
    return 0;
  }

  const down =
    Math.min(one.y + one.h, other.y + other.h) - Math.max(one.y, other.y) + gap;

  return down <= 0 ? 0 : across * down;
};

const isOver = ({ h, w, x, y }: Area, px: number, py: number) =>
  px > x && px < x + w && py > y && py < y + h;

const isInside = (outline: Outline, x: number, y: number) => {
  let one = outline.at(-1);

  for (const next of outline) {
    if (
      one !== undefined &&
      (next.x - one.x) * (y - one.y) < (next.y - one.y) * (x - one.x)
    ) {
      return false;
    }

    one = next;
  }

  return true;
};

const isNear = (one: Area, other: Area) =>
  one.x <= other.x + other.w &&
  other.x <= one.x + one.w &&
  one.y <= other.y + other.h &&
  other.y <= one.y + one.h;

interface Plot {
  readonly area: Area;
  readonly outline: Outline;
}

const plotOf = (outline: Outline) => {
  const xs = outline.map(({ x }) => x);
  const ys = outline.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);

  return {
    outline,
    area: { x, y, h: Math.max(...ys) - y, w: Math.max(...xs) - x },
  } satisfies Plot;
};

const isIn = ({ area, outline }: Plot, x: number, y: number) =>
  isOver(area, x, y) && isInside(outline, x, y);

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
  across: readonly Plot[],
  {
    outline,
    weights,
  }: { readonly outline: Plot | null; readonly weights: Ground["weights"] }
) => {
  const from = lineFrom(area, perch);
  const step = Math.hypot(from.x - perch.x, from.y - perch.y) / ALONG.length;

  const round = {
    h: Math.abs(from.y - perch.y),
    w: Math.abs(from.x - perch.x),
    x: Math.min(from.x, perch.x),
    y: Math.min(from.y, perch.y),
  } satisfies Area;

  const met = weights.filter((each) => isNear(round, each));
  const passed = across.filter((each) => isNear(round, each.area));
  let cost = 0;

  for (const part of ALONG) {
    const x = mixed(perch.x, from.x, part);
    const y = mixed(perch.y, from.y, part);

    for (const each of met) {
      if (isOver(each, x, y)) {
        cost +=
          each.weight > SOMEBODY
            ? PRICE.before
            : PRICE.line * Math.min(4, each.weight * 4);
      }
    }

    if (outline !== null && isIn(outline, x, y)) {
      cost += PRICE.through * step;
    }

    if (passed.some((each) => isIn(each, x, y))) {
      cost += PRICE.across;
    }
  }

  return cost;
};

const shareIn = ({ h, w, x, y }: Area, outline: Outline) => {
  const touched = TOUCHED.flatMap((across) =>
    TOUCHED.filter((down) => isInside(outline, x + across * w, y + down * h))
  );

  return touched.length === 0
    ? 0
    : (touched.length + CORNER) / (TOUCHED.length ** 2 + CORNER);
};

const areaOf = ({ h, w }: Tag, { x, y }: Perch, { dx, dy }: Stood) =>
  ({ h, w, x: x + dx - w / 2, y: y + dy }) satisfies Area;

const isSame = (one: Stood | null, other: Stood) =>
  one !== null &&
  one.at === other.at &&
  one.dx === other.dx &&
  one.dy === other.dy;

const besides = ({ h, perches, w }: Tag, room: Area) =>
  perches.flatMap((perch, at) =>
    (isOver(room, perch.x, perch.y) ? BESIDE : []).map(
      ([across, up], index) => ({
        perch,
        price: (at * BESIDE.length + index) * PRICE.perch,
        stood: {
          at,
          dx: (at === 0 ? 1 : -1) * (across * w + GAP),
          dy: -h / 2 - up * h,
        },
      })
    )
  );

const around = ({ h, perches, w }: Tag, room: Area) =>
  perches.flatMap((perch, at) =>
    (isOver(room, perch.x, perch.y) ? UPS : []).flatMap((up) =>
      SIDES.map((side) => ({
        perch,
        price:
          Math.min(up, NEAR_BY) * PRICE.far +
          Math.max(0, up - NEAR_BY) * PRICE.further +
          Math.abs(side) * PRICE.side +
          Math.max(0, Math.abs(side) - UPRIGHT) * PRICE.slant +
          at * PRICE.perch,
        stood: { at, dx: side * w, dy: perch.isFoot ? up : -up - h },
      }))
    )
  );

const waysOf = (tag: Tag, room: Area) =>
  tag.isSigned ? besides(tag, room) : around(tag, room);

const kept = ({ w }: Tag, perch: Perch, { x, w: wide }: Area, dx: number) =>
  clamp(dx, x + w / 2 - perch.x, x + wide - w / 2 - perch.x);

interface Put {
  readonly area: Area;
  readonly cost: number;
  readonly perch: Perch;
  readonly stood: Stood;
}

const isCrossed = (area: Area, from: Point, to: Point) => {
  const { h, w, x, y } = area;

  if (
    to.x > x - DOT &&
    to.x < x + w + DOT &&
    to.y > y - DOT &&
    to.y < y + h + DOT
  ) {
    return true;
  }

  const isBeside =
    Math.max(from.x, to.x) <= x ||
    Math.min(from.x, to.x) >= x + w ||
    Math.max(from.y, to.y) <= y ||
    Math.min(from.y, to.y) >= y + h;

  return (
    !isBeside &&
    ALONG.some((part) =>
      isOver(area, mixed(from.x, to.x, part), mixed(from.y, to.y, part))
    )
  );
};

const turn = (one: Point, two: Point, three: Point) =>
  Math.sign(
    (two.x - one.x) * (three.y - one.y) - (two.y - one.y) * (three.x - one.x)
  );

const doMeet = (from: Point, to: Point, start: Point, end: Point) =>
  turn(from, to, start) * turn(from, to, end) < 0 &&
  turn(start, end, from) * turn(start, end, to) < 0;

const crossings = (area: Area, perch: Perch, others: readonly Put[]) => {
  const own = lineFrom(area, perch);
  let cost = 0;

  for (const other of others) {
    const line = lineFrom(other.area, other.perch);

    if (
      isCrossed(other.area, own, perch) ||
      isCrossed(area, line, other.perch)
    ) {
      cost += PRICE.crossed;
    } else if (doMeet(own, perch, line, other.perch)) {
      cost += PRICE.met;
    }
  }

  return cost;
};

interface Way extends Put {
  readonly under: () => number;
  readonly line: () => number;
}

interface Choice {
  readonly tag: Tag;
  readonly ways: readonly Way[];
}

const once = (work: () => number) => {
  let made: number | null = null;

  return () => {
    made ??= work();

    return made;
  };
};

const choiceOf = (tag: Tag, { outline: seen, room, weights: all }: Ground) => {
  const outline = tag.isSigned ? null : seen;
  const across = tag.across.map(plotOf);
  const weights = [...all, ...tag.clear];
  const world = outline === null ? null : plotOf(outline);

  const ways = waysOf(tag, room).map(({ perch, price, stood: way }) => {
    const stood = { ...way, dx: kept(tag, perch, room, way.dx) };
    const area = areaOf(tag, perch, stood);

    const under = once(() =>
      weights.reduce(
        (sum, weight) => sum + overlap(area, weight, 2) * weight.weight,
        outline === null ? 0 : shareIn(area, outline) * PRICE.over
      )
    );

    return {
      area,
      perch,
      stood,
      under,
      cost:
        price +
        outside(area, room) * PRICE.out -
        (isSame(tag.had, stood) ? PRICE.stays : 0),
      line: once(() =>
        tag.isSigned
          ? 0
          : lineCost(area, perch, across, { outline: world, weights })
      ),
    } satisfies Way;
  });

  return {
    tag,
    ways: ways.toSorted((one, other) => one.cost - other.cost),
  } satisfies Choice;
};

const costIn = (
  { area, cost: least, line, perch, under }: Way,
  isChoosy: boolean,
  others: readonly Put[],
  most: number
) => {
  let cost = least + under();

  if (cost < most) {
    for (const other of others) {
      cost += overlap(area, other.area, 6) * PRICE.label;
    }
  }

  if (cost < most && isChoosy) {
    cost += crossings(area, perch, others);
  }

  return cost < most ? cost + line() : cost;
};

const placed = (
  { ways }: Choice,
  isChoosy: boolean,
  others: readonly Put[],
  was: Put | undefined
) => {
  const first = ways.filter(({ stood }) => stood === was?.stood);
  let best: Put | null = null;
  let most = Number.POSITIVE_INFINITY;

  for (const way of [...first, ...ways]) {
    if (way.cost >= most) {
      break;
    }

    const cost = costIn(way, isChoosy, others, most);

    if (cost < most) {
      best = { ...way, cost };
      most = cost;
    }
  }

  return best;
};

const standing = (
  choices: readonly Choice[],
  isChoosy: boolean,
  stood: ReadonlyMap<string, Put>
) => {
  const put = new Map(stood);

  for (const choice of choices) {
    const { tag } = choice;
    const was = put.get(tag.id);

    put.delete(tag.id);

    const best = placed(choice, isChoosy, [...put.values()], was);

    if (best !== null && best.cost <= mostFor(tag)) {
      put.set(tag.id, best);
    }
  }

  return put;
};

const costOf = (choices: readonly Choice[], put: ReadonlyMap<string, Put>) =>
  choices.reduce(
    (sum, { tag }) => sum + (put.get(tag.id)?.cost ?? TOO_MUCH),
    0
  );

const inTurn = (choices: readonly Choice[], isChoosy: boolean) => {
  const twice = (some: readonly Choice[]) =>
    standing(some, isChoosy, standing(some, isChoosy, new Map()));

  const put = twice(choices);

  const [worst] = choices.toSorted(
    (one, other) => costOf([other], put) - costOf([one], put)
  );

  if (worst === undefined || costOf([worst], put) < POOR) {
    return put;
  }

  const other = twice([worst, ...choices.filter((each) => each !== worst)]);
  const calling = choices.filter(({ tag }) => tag.isCalling);

  return costOf(calling, other) < costOf(calling, put) + YIELDS &&
    costOf(choices, other) < costOf(choices, put)
    ? other
    : put;
};

/**
 * Finds a place for each label, the first of `tags` first, where it covers as little as it can of the
 * others, of their lines and of what has a weight, outside the outline where there is room. Each that is
 * not spare is looked at once more when the others stand, and when one stands poorly all are tried again
 * with that one first. One that lies well stays where it is, and one that could only stand poorly has none,
 * unless it calls.
 */
export const labelsIn = (tags: readonly Tag[], ground: Ground) => {
  const isChoosy = ground.outline !== null;
  const choices = tags.map((tag) => choiceOf(tag, ground));

  const put = standing(
    choices.filter(({ tag }) => tag.isSpare),
    isChoosy,
    inTurn(
      choices.filter(({ tag }) => !tag.isSpare),
      isChoosy
    )
  );

  return new Map(tags.map(({ id }) => [id, put.get(id)?.stood ?? null]));
};

interface Parts {
  readonly dot: Element | null;
  drawn: string;
  dx: number;
  dy: number;
  h: number;
  isNew: boolean;
  readonly label: HTMLElement;
  readonly line: Element | null;
  stood: Stood | null;
  w: number;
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
 * nothing that the world does not say as well, and one with `data-calls` that somebody waits there. One
 * with `data-here` is of the place a person is at, which the bar over the world names, so it has none.
 * `sign` says which name can be read in the world: its label has `data-signed`, and shows no name.
 */
export const createLabels = (holder: HTMLElement) => {
  let tags = new Map<string, Parts>();

  const part = (name: string, id: string) =>
    holder.querySelector(`[data-${name}="${CSS.escape(id)}"]`);

  return {
    ids: () => [...tags.keys()],
    isSigned: (id: string) => tags.get(id)?.label.dataset.signed !== undefined,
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

        const hasLine = now !== null && !("signed" in tag.label.dataset);

        tag.label.toggleAttribute("data-off", now === null);
        tag.line?.toggleAttribute("data-off", !hasLine);
        tag.dot?.toggleAttribute("data-off", !hasLine);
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
    sign: (id: string, isSigned: boolean) => {
      const tag = tags.get(id);

      if (tag !== undefined && "signed" in tag.label.dataset !== isSigned) {
        tag.label.toggleAttribute("data-signed", isSigned);
        tag.h = tag.label.offsetHeight;
        tag.w = tag.label.offsetWidth;
        tag.stood = null;
        tag.drawn = "";
      }
    },
    sizeOf: (id: string) => {
      const tag = tags.get(id);

      return tag === undefined || tag.label.dataset.here !== undefined
        ? null
        : {
            h: tag.h,
            had: tag.stood,
            isCalling: tag.label.dataset.calls !== undefined,
            isSigned: tag.label.dataset.signed !== undefined,
            isSpare: tag.label.dataset.spare !== undefined,
            w: tag.w,
          };
    },
  };
};
