import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { PARTS } from "@/world/launch/parts";
import type { PartId } from "@/world/launch/parts";
import { NAME } from "@/world/launch/plan";
import { WORDS } from "@/world/launch/words";
import { CRADLE, LOTS, SCAFFOLD } from "@/world/launch/yard";
import type { Bay, BayKind } from "@/world/launch/yard";
import { mix, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { layRug } from "@/world/town/rug";

const RUG_UNDER = { d: 5.9, w: 5.5, x: 0, z: 3.1 };
const APRON = { d: 3.1, w: 3.7, x: 0, z: 1.8 };
const DEEP = 0.98;

const SHELLS = {
  free: { a: 2.5, b: 2.34 },
  off: { a: 1.7, b: 1.92 },
  open: { a: 2.5, b: 2.34 },
  quiet: { a: 1.8, b: 1.96 },
} as const satisfies Record<BayKind, { a: number; b: number }>;

const plaque = (
  { m, written }: PortKit,
  name: string,
  { ink, isLit, kind }: { ink: number; isLit: boolean; kind: BayKind }
) => {
  const [x, y, z] = NAME[kind];
  const wide = LOTS[kind].w > LOTS.quiet.w ? 2.9 : 2.5;

  m.box([wide, 0.7, 0.14], isLit ? PORT.bone : PORT.steelDark, {
    at: [x, y, z],
    bevel: 0.03,
  });
  m.box([wide - 0.14, 0.56, 0.16], isLit ? ink : PORT.steelDark, {
    at: [x, y, z + 0.01],
    glow: isLit ? 0.55 : 0,
  });
  written(name, {
    at: [x, y, z + 0.098],
    glow: isLit ? 1 : 0.2,
    high: 0.66,
    ink: isLit ? PORT.white : PORT.steel,
    most: wide - 0.3,
  });
};

const shell = (kit: PortKit, kind: BayKind) => {
  const { arch, blot, m } = kit;
  const { a, b } = SHELLS[kind];

  blot([0, DEEP / 2 + 0.2], [a * 2 + 1.4, 2.4], 0.42);
  arch({ a, b, from: 0, ink: PORT.wall, to: DEEP });

  for (const at of [0.05, DEEP - 0.06]) {
    m.group({ at: [0, 0, at] }, () => {
      arch({
        a: a + 0.05,
        b: b + 0.05,
        from: -0.06,
        ink: PORT.steel,
        thick: 0.16,
        to: 0.08,
      });
    });
  }

  return { a, b };
};

const inside = (kit: PortKit, a: number, b: number) => {
  const { m } = kit;
  const steps = 12;

  m.face(
    Array.from({ length: steps + 1 }, (_, step) => {
      const turn = (Math.PI * step) / steps;
      const across = Math.cos(turn);

      return [
        Math.sign(across) * Math.abs(across) ** 0.72 * (a - 0.1),
        Math.sin(turn) ** 0.72 * (b - 0.1),
        0.12,
      ] as const;
    }),
    PORT.navyDark
  );

  kit.arch({
    a: a - 0.14,
    b: b - 0.14,
    from: DEEP - 0.2,
    glow: 0.95,
    ink: PORT.lit,
    thick: 0.07,
    to: DEEP - 0.08,
  });
};

const scaffold = ({ m }: PortKit) => {
  m.box([3.4, 0.1, 0.92], PORT.steel, {
    at: [0, SCAFFOLD - 0.05, 1.48],
    front: PORT.amber,
  });

  for (const x of [-1.6, 0, 1.6]) {
    for (const z of [1.08, 1.88]) {
      m.box([0.09, SCAFFOLD - 0.08, 0.09], PORT.steelDark, {
        at: [x, (SCAFFOLD - 0.08) / 2, z],
      });
    }
  }

  for (const side of [-1, 1]) {
    m.box([0.5, 0.2, 0.5], PORT.steelDark, {
      at: [side * 1.96, 0.1, 1.2],
      bevel: 0.02,
    });
  }
};

const bottles = ({ m }: PortKit) => {
  for (const [x, ink] of [
    [2.3, PORT.amber],
    [2.58, PORT.steel],
  ] as const) {
    m.lathe(
      [
        [0.13, 0],
        [0.13, 0.7],
        [0.05, 0.84],
        [0.05, 0.92],
      ],
      9,
      ink,
      { at: [x, 0.06, 1.2] }
    );
  }
};

const works = (kit: PortKit, name: string, ink: number, part: PartId) => {
  const { a, b } = shell(kit, "open");

  inside(kit, a, b);
  scaffold(kit);
  bottles(kit);
  kit.blot([0, CRADLE], [3, 1.7], 0.42);
  shifted(kit, [0, 0.06, CRADLE], (own) => {
    PARTS[part](own);
  });
  plaque(kit, name, { ink, isLit: true, kind: "open" });
  kit.pool([0, 2.3], 3.1, 0.55);
  kit.pool([0.3, 5], 3, 0.8);
};

const shut = (kit: PortKit, name: string) => {
  const { m } = kit;
  const { a, b } = shell(kit, "off");
  const slats = 9;

  for (let slat = 0; slat < slats; slat += 1) {
    const high = (b - 0.16) / slats;
    const y = high * (slat + 0.5);
    const wide = (a - 0.12) * (1 - (y / b) ** 2.6) ** 0.42;

    m.box([wide * 2, high - 0.03, 0.1], shade(PORT.steelDark, 1.06), {
      at: [0, y, DEEP - 0.12],
      bevel: 0.02,
    });
  }

  m.box([0.5, 0.09, 0.08], PORT.navy, { at: [0, 0.4, DEEP - 0.04] });
  plaque(kit, name, { ink: PORT.steelDark, isLit: false, kind: "off" });
};

const quiet = (kit: PortKit, name: string, ink: number) => {
  const { m } = kit;
  const { a, b } = shell(kit, "quiet");

  inside(kit, a, b);
  m.box([1.7, 0.1, 0.8], PORT.steel, {
    at: [-0.3, 0.78, 1.7],
    bevel: 0.02,
    front: PORT.steelDark,
  });

  for (const side of [-1, 1]) {
    m.box([0.1, 0.74, 0.7], PORT.navy, { at: [side * 0.7 - 0.3, 0.37, 1.7] });
  }

  m.box([0.52, 0.3, 0.34], PORT.orange, {
    at: [-0.66, 0.98, 1.7],
    bevel: 0.02,
  });
  m.bar([-0.8, 1.2, 1.7], [-0.52, 1.2, 1.7], 0.03, PORT.steelDark);
  m.ball(0.27, PORT.white, { at: [0.1, 1.06, 1.72], rings: 7, sides: 14 });
  m.ball(0.2, PORT.navyDark, {
    at: [0.14, 1.06, 1.86],
    rings: 6,
    scale: [1, 0.9, 0.8],
    sides: 12,
  });
  kit.blot([-0.3, 1.8], [2, 1.2], 0.4);
  plaque(kit, name, { ink, isLit: true, kind: "quiet" });
  kit.pool([0, 1.9], 2.2, 0.5);
};

const empty = (kit: PortKit) => {
  const { a, b } = shell(kit, "free");

  inside(kit, a, b);
  scaffold(kit);

  for (const x of [-0.7, 0.7]) {
    kit.m.box([0.22, 0.42, 1.1], PORT.navy, {
      at: [x, 0.21, CRADLE],
      bevel: 0.03,
    });
  }

  plaque(kit, WORDS.free, {
    ink: mix(PORT.orange, PORT.navy, 0.2),
    isLit: true,
    kind: "free",
  });
  kit.pool([0, 2.7], 3, 0.5);
};

/** The bay of one machine: a hangar where a part of a rocket is built, or one with its door down where it is off. */
export const bayPiece = (
  { kind, name, x, z }: Bay,
  { ink, part }: { readonly ink: number; readonly part: PartId }
) => {
  const { d, w } = LOTS[kind];

  return {
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        if (kind === "open" || kind === "quiet") {
          layRug(own, kind === "open" ? RUG_UNDER : APRON, {
            rim: ink,
            top: mix(PORT.concrete, ink, 0.2),
          });
        }

        if (kind === "open") {
          works(own, name, ink, part);
        } else if (kind === "quiet") {
          quiet(own, name, ink);
        } else if (kind === "off") {
          shut(own, name);
        } else {
          empty(own);
        }
      });
    },
    key: `bay:${name}:${kind}`,
    x: x - w / 2,
    d,
    w,
    z,
  } satisfies Piece<PortKit>;
};
