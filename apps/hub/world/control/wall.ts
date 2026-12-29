import type { Room, Vec3 } from "@/world/engine/types";
import { orbitAt } from "@/world/control/atlas";
import { deg } from "@/world/control/frame";
import { onArc } from "@/world/control/kit";
import type { ControlKit, Own } from "@/world/control/kit";
import { blinks, breathes, follows, reels, sweeps } from "@/world/control/motions";
import { ROOM } from "@/world/control/palette";
import type { Suite } from "@/world/control/palette";
import { WALL } from "@/world/control/site";
import { CLOCKS, WORDS } from "@/world/control/words";
import { both, mix, shade } from "@/world/town/ink";

const { PI } = Math;
const FACE = WALL.inner - 0.06;
const SCREEN = { half: deg(31.5), high: 4.22, low: 1.62 };
const CABINET = { deep: 0.62, high: 1.36, step: deg(8.1) };
const SIGN = { far: 7.2, foot: WALL.high + 0.3, most: 9.4, tall: 1.75 };
const WARM = 0xff_c4_70;

/** A machine as the wall shows it. */
export interface Shown {
  readonly isLit: boolean;
  readonly room: Room;
  readonly suite: Suite;
}

const shell = (kit: ControlKit) => {
  const { arc, m, slope } = kit;
  const { from, high, inner, outer, to } = WALL;
  const shape = { from, inner, outer, steps: 48, to };

  arc(shape, [0, high], {
    ends: ROOM.dark,
    inside: ROOM.dark,
    outside: ROOM.darker,
    top: ROOM.walnut,
  });
  arc({ ...shape, inner: inner - 0.16, outer: outer + 0.12 }, [high, high + 0.2], {
    ends: ROOM.walnut,
    inside: ROOM.walnut,
    outside: ROOM.walnutDark,
    top: ROOM.walnutPale,
  });
  slope(shape, [FACE - 0.03, high - 0.12], [FACE - 0.03, high - 0.03], WARM, {
    shine: 0.55,
  });
  arc({ ...shape, inner: inner - 0.1, outer: inner }, [0, 0.16], {
    inside: ROOM.walnutDark,
    top: ROOM.walnut,
  });

  for (let index = 0; index <= 20; index += 1) {
    const angle = from + ((to - from) * index) / 20;

    if (Math.abs(angle) < SCREEN.half + 0.02) {
      continue;
    }

    m.bar(
      onArc(inner - 0.03, angle, 0.1),
      onArc(inner - 0.03, angle, high - 0.1),
      0.07,
      ROOM.walnut,
      { sides: 6 }
    );
  }
};

const screen = (kit: ControlKit, own: Own, shown: readonly Shown[]) => {
  const { arc, atlas, bow, m, slope } = kit;
  const { half, high, low } = SCREEN;
  const shape = { from: -half, steps: 24, to: half };

  arc(
    {
      from: -half - deg(1.3),
      inner: FACE - 0.16,
      outer: WALL.inner,
      steps: 24,
      to: half + deg(1.3),
    },
    [low - 0.15, high + 0.12],
    {
      ends: ROOM.walnut,
      inside: ROOM.walnut,
      top: ROOM.walnutPale,
    }
  );
  slope(shape, [FACE - 0.18, low], [FACE - 0.18, high], 0xff_ff_ff, {
    cell: atlas.picture("map"),
    shine: 0.72,
  });
  bow(shape, [FACE - 0.19, low - 0.02], 0.03, ROOM.brass);
  bow(shape, [FACE - 0.19, high + 0.01], 0.03, ROOM.brass);

  for (const [index, { isLit, suite }] of shown.entries()) {
    const part = shown.length === 1 ? 0.6 : 0.13 + (0.74 * index) / (shown.length - 1);
    const angle = -half + part * half * 2;
    const y = low + orbitAt(part) * (high - low);
    const at = onArc(FACE - 0.24, angle, y);

    m.group({ at, turn: [0, -angle, 0] }, () => {
      m.cyl(0.25, 0.05, isLit ? 0xff_ff_ff : 0x54_70_78, {
        shine: isLit ? 0.8 : 0,
        sides: 18,
        turn: [PI / 2, 0, 0],
      });
      m.cyl(0.19, 0.08, isLit ? suite.lamp : 0x14_30_3a, {
        shine: isLit ? 1 : 0,
        sides: 18,
        turn: [PI / 2, 0, 0],
      });
    });

    if (isLit) {
      own.halo(at, 1.9, suite.lamp, 0.85);
    }
  }

  own.halo([0, 3, -FACE + 0.6], 7.5, 0x64_e0_cc, 0.16);

  for (const [x, z] of [
    [-2.4, -5.2],
    [2.4, -5.2],
    [0, -5.7],
  ] as const) {
    own.lamp([x, z], 2.7, 0x7c_e8_d8, 0.42);
  }
};

const cabinets = (kit: ControlKit, own: Own) => {
  const { atlas, m } = kit;
  const count = 21;

  for (let index = 0; index < count; index += 1) {
    const angle = (index - (count - 1) / 2) * CABINET.step;
    const far = WALL.inner - 0.16 - CABINET.deep / 2;
    const at = onArc(far, angle, 0);
    const body = index % 5 === 2 ? ROOM.ivory : ROOM.sage;

    m.group({ at, turn: [0, -angle, 0] }, () => {
      const { deep, high } = CABINET;
      const front = deep / 2;

      m.box([0.82, high, deep], body, { at: [0, high / 2, 0], bevel: 0.035 });
      m.box([0.74, 0.1, 0.02], ROOM.coal, { at: [0, 0.12, front] });

      if (index % 5 === 2) {
        m.box([0.64, 0.46, 0.03], ROOM.coal, { at: [0, 0.98, front] });
        m.sign(0.58, 0.4, atlas.picture(index % 2 === 0 ? "waves" : "bars"), {
          at: [0, 0.98, front + 0.022],
          shine: 0.7,
        });
        m.sign(0.6, 0.143, atlas.picture("panel1"), {
          at: [0, 0.6, front + 0.012],
          shine: 0.5,
        });
      } else {
        m.box([0.72, 0.74, 0.03], ROOM.coal, { at: [0, 0.94, front] });
        m.sign(0.62, 0.147, atlas.picture(index % 2 === 0 ? "panel2" : "panel1"), {
          at: [0, 0.4, front + 0.012],
          shine: 0.5,
        });
        m.box([0.5, 0.1, 0.03], shade(ROOM.steel, 0.9), {
          at: [0, 0.68, front + 0.014],
        });
      }
    });

    if (index % 5 === 2) {
      continue;
    }

    for (const side of [-1, 1]) {
      const right = side * 0.175;
      const front = CABINET.deep / 2 + 0.045;

      const middle = [
        at[0] + Math.cos(angle) * right - Math.sin(angle) * front,
        1.06,
        at[2] + Math.sin(angle) * right + Math.cos(angle) * front,
      ] satisfies Vec3;

      own.mover(reels(index * 2 + side, -angle), middle, () => {
        m.cyl(0.158, 0.03, index % 2 === 0 ? ROOM.amber : ROOM.steel, {
          sides: 16,
          turn: [PI / 2, 0, 0],
        });
        m.cyl(0.055, 0.045, ROOM.coal, { sides: 8, turn: [PI / 2, 0, 0] });

        for (let spoke = 0; spoke < 3; spoke += 1) {
          const round = (spoke * PI * 2) / 3;

          m.box([0.05, 0.075, 0.036], ROOM.coal, {
            at: [Math.sin(round) * 0.1, Math.cos(round) * 0.1, 0],
            turn: [0, 0, -round],
          });
        }
      });
    }
  }
};

const clock = (
  { m, written }: ControlKit,
  angle: number,
  y: number,
  name: string,
  [hour, minute]: readonly [number, number]
) => {
  m.group({ at: onArc(FACE - 0.1, angle, y), turn: [0, -angle, 0] }, () => {
    m.cyl(0.36, 0.09, ROOM.brass, { sides: 22, turn: [PI / 2, 0, 0] });
    m.cyl(0.31, 0.1, ROOM.ivory, { shine: 0.3, sides: 22, turn: [PI / 2, 0, 0] });

    for (let mark = 0; mark < 12; mark += 1) {
      const round = (mark * PI) / 6;

      m.box([0.022, mark % 3 === 0 ? 0.07 : 0.035, 0.01], ROOM.coal, {
        at: [Math.sin(round) * 0.255, Math.cos(round) * 0.255, 0.054],
        turn: [0, 0, -round],
      });
    }

    for (const [part, long, wide] of [
      [(hour + minute / 60) / 12, 0.15, 0.034],
      [minute / 60, 0.23, 0.022],
    ] as const) {
      const round = part * PI * 2;

      m.box([wide, long, 0.012], ROOM.coal, {
        at: [(Math.sin(round) * long) / 2, (Math.cos(round) * long) / 2, 0.064],
        turn: [0, 0, -round],
      });
    }

    m.box([0.84, 0.22, 0.04], ROOM.walnutDark, { at: [0, -0.52, 0] });
    written(name, {
      at: [0, -0.52, 0.026],
      glow: 0.9,
      high: 0.24,
      ink: ROOM.lit,
      most: 0.78,
    });
  });
};

const panels = (kit: ControlKit, own: Own) => {
  const { m, picture } = kit;

  const framed = (
    angle: number,
    y: number,
    [wide, high]: readonly [number, number],
    make: () => void
  ) => {
    m.group({ at: onArc(FACE - 0.08, angle, y), turn: [0, -angle, 0] }, () => {
      m.box([wide + 0.16, high + 0.16, 0.12], ROOM.walnut, { bevel: 0.03 });
      make();
    });
  };

  framed(deg(-47), 2.62, [1.7, 1.17], () => {
    picture("waves", [1.7, 1.17], { at: [0, 0, 0.068], shine: 0.7 });
  });
  framed(deg(47), 2.62, [1.44, 1.2], () => {
    picture("radar", [1.44, 1.2], { at: [0, 0, 0.068], shine: 0.7 });
  });

  const at = onArc(FACE - 0.18, deg(47), 2.62);

  own.mover(sweeps(-deg(47)), at, () => {
    m.box([0.028, 0.52, 0.012], ROOM.mint, { at: [0, 0.26, 0], shine: 1 });
  });
  own.halo(at, 2.4, 0x64_e0_cc, 0.24);
  own.halo(onArc(FACE - 0.3, deg(-47), 2.62), 2.6, 0x64_e0_cc, 0.22);

  framed(deg(-66), 2.62, [1.2, 0.85], () => {
    picture("bars", [1.2, 0.85], { at: [0, 0, 0.068], shine: 0.7 });
  });

  for (const [index, name] of CLOCKS.entries()) {
    const times = [
      [10, 9],
      [3, 9],
      [12, 0],
    ] as const;

    clock(
      kit,
      deg(62 + index * 9.4),
      2.86,
      name,
      times[index] ?? times[2]
    );
  }
};

const sign = (kit: ControlKit, own: Own, name: string) => {
  const { arc, atlas, bow, m, slope } = kit;
  const { far, foot, most, tall } = SIGN;
  const print = atlas.letters(name, true);
  const high = Math.min(tall, most / print.ratio);
  const half = (high * print.ratio) / far / 2;
  const base = foot + (tall - high) * 0.4;
  const steps = 30;
  const shape = { from: -half, steps, to: half };
  const layers = 9;

  for (let layer = layers; layer > 0; layer -= 1) {
    const r = far + layer * 0.034;

    slope(
      shape,
      [r, base],
      [r, base + high],
      shade(ROOM.walnut, 0.72 + (0.4 * (layers - layer)) / layers),
      { cell: print }
    );
  }

  slope(shape, [far, base], [far, base + high], both(0xff_a8_1c, 0xff_c4_54), {
    cell: print,
    shine: 0.82,
  });

  const rim = { from: -half - deg(2), steps: 26, to: half + deg(2) };

  bow(rim, [far + 0.36, base + high * 0.26], 0.05, ROOM.brass);
  bow(rim, [far + 0.36, base + high * 0.72], 0.05, ROOM.brass);

  for (let post = 0; post <= 8; post += 1) {
    const angle = rim.from + ((rim.to - rim.from) * post) / 8;

    m.bar(
      onArc(far + 0.36, angle, WALL.high),
      onArc(far + 0.36, angle, base + high * 0.78),
      0.05,
      ROOM.brass
    );
    m.bar(
      onArc(far + 0.36, angle, base + high * 0.7),
      onArc(far + 0.9, angle, WALL.high - 0.4),
      0.035,
      ROOM.walnutDark
    );
  }

  arc(
    { from: rim.from, inner: far - 0.2, outer: far + 0.42, steps: 20, to: rim.to },
    [WALL.high + 0.19, WALL.high + 0.25],
    { ends: ROOM.brass, inside: ROOM.brass, top: ROOM.brass }
  );

  const lights = Math.max(3, Math.round(half * 9));

  for (let light = 0; light < lights; light += 1) {
    const angle = -half + ((light + 0.5) * half * 2) / lights;

    own.halo(
      onArc(far - 0.2, angle, base + high * 0.5),
      3.4,
      0xff_a8_38,
      0.3
    );
  }

  m.group({ at: onArc(WALL.inner - 0.28, 0, WALL.high - 0.02) }, () => {
    m.box([2.1, 0.42, 0.08], ROOM.brass, { bevel: 0.03 });
    m.sign(2, 0.36, atlas.picture("plate"), {
      at: [0, 0, 0.045],
      glow: 0.8,
    });
  });
};

const dish = (kit: ControlKit, own: Own) => {
  const { m } = kit;
  const at = onArc(WALL.inner + 0.2, deg(-66), WALL.high + 0.2);

  m.cyl(0.42, 0.22, ROOM.walnut, { at: [at[0], at[1] + 0.1, at[2]], sides: 14 });
  m.cyl(0.13, 0.9, ROOM.steel, {
    at: [at[0], at[1] + 0.6, at[2]],
    sides: 10,
  });
  own.mover(follows, [at[0], at[1] + 1.05, at[2]], () => {
    m.group({ at: [0, 0.1, 0.06], turn: [0.95, 0.35, 0] }, () => {
      m.lathe(
        [
          [0.1, -0.1],
          [0.55, 0.02],
          [0.95, 0.24],
          [1.22, 0.5],
        ],
        26,
        ROOM.ivory,
        { isOpen: true }
      );
      m.lathe(
        [
          [1.22, 0.5],
          [0.95, 0.265],
          [0.55, 0.045],
          [0.02, -0.06],
        ],
        26,
        shade(ROOM.ivory, 0.95),
        { isOpen: true }
      );

      for (let foot = 0; foot < 3; foot += 1) {
        const round = (foot * PI * 2) / 3 + 0.4;

        m.bar(
          [Math.sin(round) * 1.05, 0.36, Math.cos(round) * 1.05],
          [0, 1.1, 0],
          0.025,
          ROOM.steel
        );
      }

      m.cyl(0.11, 0.24, ROOM.amber, { at: [0, 1.08, 0], shine: 0.5, sides: 10 });
    });
  });

  // somebody who found out that a dish is warm in the sun
  m.group({ at: [at[0] + 0.62, at[1], at[2] - 0.2], turn: [0, 0.7, 0] }, () => {
    m.ball(1, 0x9a_a8_b8, {
      at: [0, 0.14, 0],
      rings: 5,
      scale: [0.1, 0.11, 0.17],
      sides: 9,
    });
    m.ball(0.075, 0x6c_8c_94, { at: [0, 0.29, 0.11], rings: 4, sides: 8 });
    m.cyl(0.02, 0.07, ROOM.amber, {
      at: [0, 0.28, 0.2],
      end: 0.003,
      sides: 4,
      turn: [PI / 2, 0, 0],
    });
  });
};

const cat = ({ m }: ControlKit, { mover }: Own) => {
  const angle = -CABINET.step * 5;
  const at = onArc(WALL.inner - 0.46, angle, CABINET.high + 0.005);
  const fur = 0xf0_a0_44;

  mover(breathes(-angle + 0.15), at, () => {
    m.ball(1, fur, {
      at: [0, 0.15, 0],
      rings: 6,
      scale: [0.33, 0.17, 0.22],
      sides: 12,
    });
    m.ball(0.15, fur, { at: [0.27, 0.16, 0.1], rings: 6, sides: 10 });
    m.ball(1, ROOM.ivory, {
      at: [0.31, 0.12, 0.21],
      rings: 4,
      scale: [0.08, 0.055, 0.05],
      sides: 8,
    });

    for (const side of [-1, 1]) {
      m.cyl(0.055, 0.11, fur, {
        at: [0.27 + side * 0.08, 0.31, 0.09],
        end: 0.005,
        sides: 4,
      });
    }

    for (const x of [-0.14, 0, 0.14]) {
      m.box([0.035, 0.02, 0.26], 0xd0_78_28, { at: [x, 0.315, 0] });
    }

    m.bar([-0.3, 0.1, 0.05], [-0.36, -0.12, 0.27], 0.045, fur);
    m.bar([-0.36, -0.12, 0.27], [-0.3, -0.34, 0.3], 0.042, 0xd0_78_28);
  });
};

/** The wall that goes round, with the map of all machines, what stands under it and the sign over it. */
export const buildWall = (
  kit: ControlKit,
  shown: readonly Shown[],
  { hasCat, name }: { readonly hasCat: boolean; readonly name: string }
) => {
  kit.stand({ u: 0, v: 0 }, (own) => {
    shell(kit);
    screen(kit, own, shown);
    cabinets(kit, own);
    panels(kit, own);
    sign(kit, own, name.trim() === "" ? WORDS.house : name);
    dish(kit, own);

    if (hasCat) {
      cat(kit, own);
    }

    own.mover(
      blinks(1.8, 0),
      onArc(WALL.outer - 0.2, WALL.to - deg(1.2), WALL.high + 0.34),
      () => {
        kit.m.ball(0.12, ROOM.amber, { shine: 1, sides: 10 });
      }
    );
  });
};

/** How the wall is painted, for what stands before it. */
export const BACKDROP = mix(ROOM.dark, ROOM.darker, 0.5);
