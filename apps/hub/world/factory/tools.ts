import type { WorksKit } from "@/world/factory/kit";
import { spins, strikes } from "@/world/factory/motions";
import { WORKS } from "@/world/factory/palette";
import { both, shade } from "@/world/town/ink";

const { PI } = Math;
const SIDE = [0, 0, PI / 2] as const;
const FRONT = [PI / 2, 0, 0] as const;
const HOT = both(0xff_a8_40, 0xff_b4_4c);

const wheel = (
  { m }: WorksKit,
  radius: number,
  ink: number,
  spokes: number
) => {
  m.lathe(
    [
      [radius * 0.78, -0.08],
      [radius, -0.08],
      [radius, 0.08],
      [radius * 0.78, 0.08],
      [radius * 0.78, -0.08],
    ],
    20,
    ink,
    { isFlat: true, isOpen: true, turn: FRONT }
  );
  m.cyl(radius * 0.2, 0.24, WORKS.brass, { sides: 10, turn: FRONT });

  for (let index = 0; index < spokes; index += 1) {
    const turn = (index / spokes) * PI * 2;

    m.bar(
      [0, 0, 0],
      [Math.sin(turn) * radius * 0.84, Math.cos(turn) * radius * 0.84, 0],
      radius * 0.08,
      ink,
      { sides: 5 }
    );
  }
};

const press = (kit: WorksKit) => {
  const { edged, m, mover } = kit;

  edged([1.7, 0.72, 0.95], [-0.2, 0, 0.62], { ink: WORKS.green });

  for (const side of [-1, 1]) {
    m.box([0.3, 1.6, 0.7], WORKS.green, {
      at: [-0.2 + side * 0.72, 1.1, 0.55],
      bevel: 0.05,
    });
  }

  m.box([1.9, 0.46, 0.86], WORKS.green, {
    at: [-0.2, 1.88, 0.55],
    bevel: 0.08,
    top: WORKS.greenPale,
  });
  mover(strikes(0.34, 2.6), [-0.2, 1.42, 0.6], () => {
    m.box([0.3, 0.7, 0.3], WORKS.steel, { at: [0, 0.2, 0] });
    m.box([0.86, 0.26, 0.6], WORKS.yellow, { at: [0, -0.16, 0], bevel: 0.03 });
  });
  mover(spins([0, 0, 1], 0.38), [1.42, 1.36, 0.7], () => {
    wheel(kit, 0.72, WORKS.greenDark, 5);
  });
  m.box([0.34, 1.36, 0.4], WORKS.greenDark, { at: [1.42, 0.68, 0.36] });
};

const kiln = ({ blot, halo, lamp, m }: WorksKit) => {
  const brick = WORKS.clay;

  blot([0, 0.7], [3.2, 2.2], 0.4);
  m.lathe(
    [
      [1.22, 0],
      [1.22, 0.9],
      [1.08, 1.32],
      [0.74, 1.72],
      [0.3, 1.94],
      [0.3, 2.06],
    ],
    18,
    brick,
    {
      at: [0, 0, 0.6],
      isFlat: true,
      paint: (up, round) =>
        shade(
          brick,
          0.92 + ((Math.floor(round * 18) + Math.floor(up * 5)) % 2) * 0.12
        ),
      scale: [1, 1, 0.8],
    }
  );
  m.lathe(
    [
      [1.27, 0.86],
      [1.27, 1.02],
      [1.2, 1.02],
    ],
    18,
    WORKS.greenDark,
    { at: [0, 0, 0.6], isFlat: true, isOpen: true, scale: [1, 1, 0.8] }
  );
  m.cyl(0.38, 0.12, WORKS.greenDark, { at: [0, 2.06, 0.6], sides: 12 });

  for (const [x, turn] of [
    [0, 0],
    [-0.98, -0.95],
  ] as const) {
    m.group({ at: [x, 0.98, x === 0 ? 1.58 : 1.1], turn: [0, turn, 0] }, () => {
      m.box([0.72, 0.62, 0.12], WORKS.greenDeep, { bevel: 0.05 });
      m.box([0.5, 0.4, 0.04], HOT, { at: [0, 0, 0.06], shine: 0.9 });

      for (const bar of [-1, 0, 1]) {
        m.box([0.05, 0.42, 0.03], WORKS.greenDeep, {
          at: [bar * 0.14, 0, 0.09],
        });
      }
    });
  }

  halo([0, 1, 1.75], 1.7, 0xff_a0_40, 0.4);
  lamp([0, 2], 1.8, 0xff_a4_48, 0.7);
};

const lathe = (kit: WorksKit) => {
  const { edged, m, mover } = kit;

  edged([3.7, 0.86, 0.8], [0, 0, 0.6], { ink: WORKS.green });
  m.box([1, 0.98, 0.9], WORKS.green, {
    at: [-1.3, 1.34, 0.6],
    bevel: 0.08,
    top: WORKS.greenPale,
  });
  m.box([0.5, 0.62, 0.62], WORKS.green, {
    at: [1.5, 1.16, 0.6],
    bevel: 0.06,
    top: WORKS.greenPale,
  });
  m.cyl(0.13, 0.5, WORKS.steel, { at: [1.14, 1.3, 0.6], sides: 8, turn: SIDE });
  mover(spins([1, 0, 0], 0.9), [-0.72, 1.36, 0.6], () => {
    m.cyl(0.44, 0.2, WORKS.yellow, { sides: 8, turn: SIDE });
    m.group({ at: [0.9, 0, 0], turn: [0, 0, -PI / 2] }, () => {
      m.lathe(
        [
          [0.12, -0.8],
          [0.24, -0.6],
          [0.17, -0.3],
          [0.27, 0.02],
          [0.15, 0.34],
          [0.22, 0.56],
          [0.1, 0.8],
        ],
        8,
        WORKS.pine,
        { isFlat: true }
      );
    });
  });
  m.cyl(0.34, 0.1, WORKS.greenDark, {
    at: [-1.3, 1.36, 1.08],
    sides: 14,
    turn: FRONT,
  });
};

const booth = ({ lamp, m }: WorksKit) => {
  const [w, high, d] = [3.1, 1.96, 1.15];
  const cool = both(0xf4_f0_e0, 0xe4_dc_c0);

  m.box([w, 0.24, d], WORKS.greenDark, { at: [0, 0.12, 0.62] });
  m.box([w, high, 0.12], cool, { at: [0, high / 2, 0.12], glow: 0.35 });

  for (const side of [-1, 1]) {
    m.box([0.14, high, d], WORKS.green, {
      at: [side * (w / 2 - 0.07), high / 2, 0.62],
    });
  }

  m.box([w + 0.1, 0.34, d + 0.1], WORKS.green, {
    at: [0, high, 0.62],
    bevel: 0.05,
    top: WORKS.greenPale,
  });

  for (const [x, z, ink] of [
    [1.16, 0.86, 0x3c_90_d0],
    [0.82, 1.02, WORKS.yellow],
    [-1.18, 0.98, 0x34_a4_8c],
  ] as const) {
    m.cyl(0.15, 0.3, WORKS.steel, { at: [x, 0.39, z], sides: 12, top: ink });
  }

  for (const [x, y, size, ink] of [
    [-0.9, 1.2, 0.4, 0x3c_90_d0],
    [-0.2, 1.42, 0.32, WORKS.yellow],
    [0.5, 1.1, 0.42, 0x34_a4_8c],
    [1.02, 1.5, 0.22, 0x8c_6c_c8],
  ] as const) {
    m.cyl(size, 0.02, ink, {
      at: [x, y, 0.19],
      glow: 0.35,
      sides: 14,
      turn: FRONT,
    });
  }

  lamp([0, 1.5], 2, 0xff_f0_cc, 0.6);
};

const loom = ({ m, slab }: WorksKit) => {
  const cloth = [0x3c_90_a8, 0xf0_dc_a8, WORKS.yellow, 0xf0_dc_a8] as const;

  for (const side of [-1, 1]) {
    for (const z of [0.2, 1.1]) {
      m.box([0.2, z < 0.5 ? 2.12 : 1.05, 0.2], WORKS.pineDark, {
        at: [side * 1.5, z < 0.5 ? 1.06 : 0.52, z],
      });
    }

    m.box([0.16, 0.16, 1.1], WORKS.pineDark, { at: [side * 1.5, 0.5, 0.65] });
  }

  m.cyl(0.2, 3.3, WORKS.pine, { at: [0, 2.08, 0.2], sides: 10, turn: SIDE });
  m.cyl(0.24, 3.1, WORKS.cream, { at: [0, 0.98, 1.1], sides: 10, turn: SIDE });
  m.box([3, 0.14, 0.14], WORKS.green, { at: [0, 1.72, 0.6] });

  const count = 12;

  for (let index = 0; index < count; index += 1) {
    const [from, to] = [
      -1.32 + (index / count) * 2.64,
      -1.32 + ((index + 1) / count) * 2.64,
    ];

    const ink = cloth[index % cloth.length] ?? WORKS.cream;

    slab(
      [
        [from, 1.2, 1.12],
        [to, 1.2, 1.12],
        [to, 2.1, 0.36],
        [from, 2.1, 0.36],
      ],
      "front",
      ink
    );
  }
};

const drill = (kit: WorksKit) => {
  const { edged, m, mover } = kit;

  edged([1.9, 0.8, 0.95], [0, 0, 0.62], { ink: WORKS.green });
  m.cyl(0.19, 1.5, WORKS.steel, { at: [-0.5, 1.3, 0.45], sides: 12 });
  m.box([1.5, 0.62, 0.66], WORKS.green, {
    at: [0.05, 1.82, 0.55],
    bevel: 0.12,
    top: WORKS.greenPale,
  });
  mover(strikes(0.36, 3.1), [0.44, 1.4, 0.62], () => {
    m.cyl(0.15, 0.5, WORKS.steel, { at: [0, 0.12, 0], sides: 10 });
    m.cyl(0.02, 0.5, WORKS.steelDark, {
      at: [0, -0.3, 0],
      end: 0.07,
      sides: 6,
    });
  });
  mover(spins([0, 0, 1], 0.12), [1, 1.7, 0.92], () => {
    wheel(kit, 0.5, WORKS.yellow, 3);
  });
  m.box([0.8, 0.3, 0.5], WORKS.pine, { at: [0.44, 0.95, 0.62], bevel: 0.02 });
};

/** The big machine tool that each cell has one of, each known by its outline. */
export const TOOLS = [lathe, kiln, press, booth, loom, drill] as const;
