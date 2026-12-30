import type { Vec2, Vec3 } from "@/world/engine/types";
import {
  BELT,
  bendIn,
  CELL,
  CHUTE,
  endOf,
  runAt,
  stileIn,
} from "@/world/factory/floor";
import type { Hall, Site } from "@/world/factory/floor";
import type { WorksKit } from "@/world/factory/kit";
import { STILE } from "@/world/factory/lanes";
import { goesOn } from "@/world/factory/motions";
import { WORKS } from "@/world/factory/palette";
import { archIn } from "@/world/factory/plan";
import type { Piece } from "@/world/town/kit";

const PITCH = 0.7;
const HALF = BELT.w / 2;
const SIDE = 0.24;
const RAIL = 0.09;
const TOP = BELT.high - 0.03;
const PLATE = 0.62;

interface Run {
  readonly from: Vec2;
  readonly isOn: boolean;
  readonly long: number;
  readonly way: Vec2;
}

const chevrons = (
  { mover, slab }: WorksKit,
  { from, isOn, long, way }: Run
) => {
  const count = Math.max(1, Math.round(long / PITCH));
  const pitch = long / count;
  const [wayX, wayZ] = way;

  const at = (along: number, across: number) =>
    [
      from[0] + wayX * along - wayZ * across,
      TOP + 0.006,
      from[1] + wayZ * along + wayX * across,
    ] satisfies Vec3;

  const draw = () => {
    for (let index = 0; index < count; index += 1) {
      const nose = index * pitch;

      for (const side of [-1, 1]) {
        slab(
          [
            at(nose, 0),
            at(nose - 0.17, side * 0.27),
            at(nose - 0.29, side * 0.27),
            at(nose - 0.12, 0),
          ],
          "up",
          WORKS.beltLine
        );
      }
    }
  };

  if (isOn) {
    mover(goesOn([wayX * pitch, 0, wayZ * pitch]), [0, 0, 0], draw);
  } else {
    draw();
  }
};

const stretch = (kit: WorksKit, { from, isOn, long, way }: Run) => {
  const { blot, m } = kit;
  const [x, z] = [from[0] + (way[0] * long) / 2, from[1] + (way[1] * long) / 2];
  const isAcross = way[0] !== 0;

  const box = (
    wide: number,
    high: number,
    deep: number,
    ink: number,
    { bevel = 0, off = 0, y }: { bevel?: number; off?: number; y: number }
  ) => {
    m.box(isAcross ? [wide, high, deep] : [deep, high, wide], ink, {
      at: isAcross ? [x, y, z + off] : [x + off, y, z],
      bevel,
    });
  };

  blot([x, z], isAcross ? [long * 1.1, 1.5] : [1.5, long * 1.1], 0.36);
  box(long, 0.02, BELT.w, WORKS.belt, { y: TOP - 0.01 });
  chevrons(kit, { from, isOn, long, way });

  for (const side of [-1, 1]) {
    box(long, SIDE, 0.06, WORKS.green, {
      off: side * (HALF + 0.03),
      y: BELT.high - 0.02 - SIDE / 2,
    });
    box(long, RAIL, 0.11, WORKS.yellow, {
      bevel: 0.02,
      off: side * (HALF + 0.03),
      y: BELT.high + 0.02,
    });
  }

  for (const part of [0.14, 0.86]) {
    const along = (part - 0.5) * long;

    for (const side of [-1, 1]) {
      m.box([0.12, BELT.high - SIDE, 0.12], WORKS.greenDark, {
        at: isAcross
          ? [x + along, (BELT.high - SIDE) / 2, z + side * (HALF - 0.04)]
          : [x + side * (HALF - 0.04), (BELT.high - SIDE) / 2, z + along],
      });
    }
  }
};

const corner = ({ blot, m }: WorksKit, [x, z]: Vec2) => {
  blot([x, z], [2, 2], 0.4);
  m.cyl(0.3, BELT.high - 0.2, WORKS.greenDark, {
    at: [x, (BELT.high - 0.2) / 2, z],
    end: 0.36,
    sides: 12,
  });
  m.cyl(PLATE + 0.09, 0.2, WORKS.green, {
    at: [x, BELT.high - 0.1, z],
    sides: 22,
    top: WORKS.steel,
  });
  m.lathe(
    [
      [PLATE + 0.12, BELT.high - 0.03],
      [PLATE + 0.12, BELT.high + 0.055],
      [PLATE, BELT.high + 0.055],
      [PLATE, BELT.high],
    ],
    22,
    WORKS.yellow,
    { at: [x, 0, z], isFlat: true, isOpen: true }
  );
  m.cyl(PLATE, 0.02, WORKS.steel, {
    at: [x, BELT.high, z],
    sides: 22,
    top: WORKS.steel,
  });
  m.cyl(0.13, 0.05, WORKS.steelDark, {
    at: [x, BELT.high + 0.03, z],
    sides: 8,
  });
};

const steps = ({ blot, m }: WorksKit, [x, z]: Vec2) => {
  const { deck, foot, high, w } = STILE;
  const count = 3;
  const deep = (foot - deck) / count;

  blot([x, z], [1.5, 3.4], 0.34);

  for (const side of [-1, 1]) {
    for (let index = 0; index < count; index += 1) {
      const up = (high * (count - index)) / (count + 1);

      m.box([w, 0.08, deep + 0.05], WORKS.greenPale, {
        at: [x, up - 0.04, z + side * (deck + (index + 0.5) * deep)],
        bevel: 0.015,
      });
    }

    for (const edge of [-1, 1]) {
      m.bar(
        [x + edge * (w / 2 - 0.03), 0.02, z + side * foot],
        [x + edge * (w / 2 - 0.03), high - 0.06, z + side * deck],
        0.045,
        WORKS.greenDark,
        { sides: 4 }
      );
      m.bar(
        [x + edge * (w / 2), high, z + side * deck],
        [x + edge * (w / 2), high + 0.6, z + side * deck],
        0.035,
        WORKS.yellow,
        { sides: 5 }
      );
    }
  }

  m.box([w, 0.08, deck * 2 + 0.04], WORKS.greenPale, {
    at: [x, high - 0.04, z],
    bevel: 0.015,
  });

  for (const edge of [-1, 1]) {
    m.bar(
      [x + (edge * w) / 2, high + 0.6, z - deck],
      [x + (edge * w) / 2, high + 0.6, z + deck],
      0.04,
      WORKS.yellow,
      { sides: 5 }
    );
  }
};

interface Part {
  readonly at: Vec2;
  readonly key: string;
  readonly long: number;
  readonly way: Vec2;
}

const partsIn = (site: Site) => {
  const { across, first, gate, runs, until } = site;
  const parts: Part[] = [];

  for (let run = 0; run < runs; run += 1) {
    const isRight = run % 2 === 0;
    const isLast = run === runs - 1;
    const z = runAt(site, run);
    const bend = bendIn(site, run);
    const before = run === 0 ? CHUTE.x : bendIn(site, run - 1);
    const after = isLast ? gate.x : bend;
    const [start, end] = isRight ? [first, until] : [until, first];
    const way = [isRight ? 1 : -1, 0] as const;

    parts.push(
      {
        at: [before, z],
        key: `in:${run}`,
        long: Math.abs(start - before),
        way,
      },
      { at: [end, z], key: `out:${run}`, long: Math.abs(after - end), way }
    );

    for (let column = 0; column < across; column += 1) {
      const from = isRight ? column : column + 1;

      parts.push({
        way,
        at: [first + from * CELL.w, z],
        key: `${run}:${column}`,
        long: CELL.w,
      });
    }

    if (!isLast) {
      parts.push({
        at: [bend, z],
        key: `down:${run}`,
        long: runAt(site, run + 1) - z,
        way: [0, 1],
      });
    }
  }

  parts.push({
    at: [gate.x, endOf(site)],
    key: "gate",
    long: archIn(site)[2] - endOf(site) + 0.42,
    way: [0, 1],
  });

  return parts;
};

const cornersIn = (site: Site) => [
  ...Array.from({ length: site.runs - 1 }, (_, run) => [
    {
      at: [bendIn(site, run), runAt(site, run)],
      key: `bend:${run}`,
    } as const,
    {
      at: [bendIn(site, run), runAt(site, run + 1)],
      key: `turn:${run}`,
    } as const,
  ]).flat(),
  { at: [site.gate.x, endOf(site)], key: "last" } as const,
];

/** The belt that goes through the whole hall, from the foot of the chute to the arch. */
export const beltPieces = ({ cells, site }: Hall) => {
  const isOn = cells.some(({ kind }) => kind === "open");

  return [
    ...partsIn(site).map(({ at, key, long, way }) => {
      const [x, z] = at;
      const [wide, deep] = way[0] === 0 ? [BELT.w, long] : [long, BELT.w];

      return {
        build: (kit) => {
          stretch(kit, { from: at, isOn, long, way });
        },
        d: deep,
        key: `belt:${key}`,
        w: wide,
        x: way[0] === 0 ? x - HALF : Math.min(x, x + way[0] * long),
        z: way[0] === 0 ? z : z - HALF,
      } satisfies Piece<WorksKit>;
    }),
    ...cornersIn(site).map(
      ({ at, key }) =>
        ({
          build: (kit) => {
            corner(kit, at);
          },
          d: PLATE * 2,
          key: `corner:${key}`,
          w: PLATE * 2,
          x: at[0] - PLATE,
          z: at[1] - PLATE,
        }) satisfies Piece<WorksKit>
    ),
    ...Array.from({ length: site.runs }, (_, run) => {
      const at = [stileIn(site), runAt(site, run)] as const;

      return {
        build: (kit) => {
          steps(kit, at);
        },
        d: STILE.foot * 2,
        key: `stile:${run}`,
        w: STILE.w,
        x: at[0] - STILE.w / 2,
        z: at[1] - STILE.foot,
      } satisfies Piece<WorksKit>;
    }),
  ];
};
