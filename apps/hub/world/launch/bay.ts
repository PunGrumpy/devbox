import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { PARTS } from "@/world/launch/parts";
import type { PartId } from "@/world/launch/parts";
import { NAME } from "@/world/launch/plan";
import { WORDS } from "@/world/launch/words";
import { CRADLE, LOT, SCAFFOLD } from "@/world/launch/yard";
import type { Bay } from "@/world/launch/yard";
import { mix, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { layRug } from "@/world/town/rug";

const RUG_UNDER = { d: 6, w: 5.1, x: 0, z: 3.05 };
const SHELL = { b: 2.16, deep: 0.98 } as const;
const HALVES = { free: 2.3, off: 1.72, open: 2.3 } as const;

const plaque = (
  { m, written }: PortKit,
  name: string,
  { ink, isLit, kind }: { ink: number; isLit: boolean; kind: Bay["kind"] }
) => {
  const [x, y, z] = NAME[kind];
  const wide = kind === "off" ? 2.5 : 2.8;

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

const shell = (kit: PortKit, kind: Bay["kind"]) => {
  const { arch, blot, m } = kit;
  const a = HALVES[kind];
  const b = kind === "off" ? SHELL.b - 0.24 : SHELL.b;

  blot([0, SHELL.deep / 2 + 0.2], [a * 2 + 1.4, 2.4], 0.42);
  arch({ a, b, from: 0, ink: PORT.wall, to: SHELL.deep });

  for (const at of [0.05, SHELL.deep - 0.06]) {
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
    from: SHELL.deep - 0.2,
    glow: 0.95,
    ink: PORT.lit,
    thick: 0.07,
    to: SHELL.deep - 0.08,
  });
};

const scaffold = ({ m }: PortKit) => {
  m.box([3, 0.1, 0.92], PORT.steel, {
    at: [0, SCAFFOLD - 0.05, 1.34],
    front: PORT.amber,
  });

  for (const x of [-1.42, 0, 1.42]) {
    for (const z of [0.94, 1.74]) {
      m.box([0.09, SCAFFOLD - 0.08, 0.09], PORT.steelDark, {
        at: [x, (SCAFFOLD - 0.08) / 2, z],
      });
    }
  }

  for (const side of [-1, 1]) {
    m.box([0.5, 0.2, 0.5], PORT.steelDark, {
      at: [side * 1.78, 0.14, 1.1],
      bevel: 0.02,
    });
  }
};

const bottles = ({ m }: PortKit) => {
  for (const [x, ink] of [
    [2.08, PORT.amber],
    [2.36, PORT.steel],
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
  kit.pool([0, 2.7], 3.3, 0.5);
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
      at: [0, y, SHELL.deep - 0.12],
      bevel: 0.02,
    });
  }

  m.box([0.5, 0.09, 0.08], PORT.navy, { at: [0, 0.4, SHELL.deep - 0.04] });
  plaque(kit, name, { ink: PORT.steelDark, isLit: false, kind: "off" });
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
  const w = kind === "off" ? LOT.shut : LOT.w;

  return {
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        if (kind === "open") {
          layRug(own, RUG_UNDER, {
            rim: ink,
            top: mix(PORT.concrete, ink, 0.2),
          });
          works(own, name, ink, part);
        } else if (kind === "off") {
          shut(own, name);
        } else {
          empty(own);
        }
      });
    },
    d: LOT.d,
    key: `bay:${name}:${kind}`,
    x: x - w / 2,
    w,
    z,
  } satisfies Piece<PortKit>;
};
