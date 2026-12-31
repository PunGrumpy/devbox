import { clamp, smooth } from "@/world/engine/motion";
import type { Now, Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/kitchen/atlas";
import { DEEP, STREET } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { HOUSE } from "@/world/kitchen/palette";
import { both } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import type { Put, Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;

/** How long the motorbike is away, and how long it waits for more work before that. */
export const RIDE = { away: 11, boards: 2 } as const;

const AT = { back: 7, down: 10.6, gone: 4.6, up: 0.6 };
const WIDE = 3;
const LONG = 4;
const WHEEL = 0.38;
const AXLES = [-0.78, 0.82] as const;
const RACK = { x: -0.86, y: 1 } as const;
const PUFFS = 5;
const SIDES = [-1, 1] as const;
const ACROSS = [PI / 2, 0, 0] as const;
const DUCK = 0xff_d0_4c;
const BILL = 0xf0_8c_2c;

const frame = (m: Mesher) => {
  m.bar([-0.78, WHEEL, 0], [-0.1, 0.5, 0], 0.09, HOUSE.steelDark);
  m.box([0.5, 0.26, 0.24], HOUSE.steel, { at: [-0.02, 0.42, 0], bevel: 0.04 });
  m.bar([-0.3, 0.3, 0.2], [-1.06, 0.36, 0.22], 0.075, HOUSE.steel, {
    end: 0.09,
  });
  m.bar([-0.24, 0.72, 0], [0.5, 0.56, 0], 0.13, HOUSE.blue);
  m.box([0.96, 0.26, 0.34], HOUSE.blue, {
    at: [-0.5, 0.74, 0],
    bevel: 0.08,
  });
  m.box([0.84, 0.11, 0.36], HOUSE.teakDark, {
    at: [-0.3, 0.92, 0],
    bevel: 0.04,
  });
  m.box([0.1, 0.72, 0.52], HOUSE.bone, {
    at: [0.5, 0.72, 0],
    bevel: 0.04,
    turn: [0, 0, 0.28],
  });
  m.box([0.03, 0.5, 0.3], HOUSE.blue, {
    at: [0.565, 0.73, 0],
    turn: [0, 0, 0.28],
  });

  for (const side of SIDES) {
    m.bar(
      [0.82, WHEEL, side * 0.09],
      [0.46, 1.14, side * 0.07],
      0.045,
      HOUSE.steel
    );
    m.bar([0.4, 1.2, 0], [0.24, 1.3, side * 0.36], 0.035, HOUSE.steelDark);
    m.bar(
      [0.24, 1.3, side * 0.32],
      [0.18, 1.31, side * 0.46],
      0.05,
      HOUSE.char
    );
    m.bar(
      [0.32, 1.26, side * 0.26],
      [0.36, 1.56, side * 0.36],
      0.018,
      HOUSE.steel
    );
    m.cyl(0.085, 0.03, HOUSE.bluePale, {
      at: [0.36, 1.58, side * 0.37],
      sides: 9,
      turn: [0, 0, PI / 2],
    });
  }

  m.box([0.24, 0.26, 0.3], HOUSE.blue, { at: [0.46, 1.16, 0], bevel: 0.06 });
  m.cyl(0.11, 0.05, HOUSE.lit, {
    at: [0.6, 1.17, 0],
    shine: 0.95,
    sides: 11,
    turn: [0, 0, PI / 2],
  });
  m.box([0.42, 0.05, 0.22], HOUSE.bone, {
    at: [0.84, 0.8, 0],
    bevel: 0.02,
    turn: [0, 0, -0.1],
  });
  m.box([0.05, 0.1, 0.24], HOUSE.amber, {
    at: [-1.02, 0.74, 0],
    shine: 0.6,
  });
};

const rack = (m: Mesher) => {
  m.box([0.72, 0.05, 1.06], HOUSE.teak, {
    at: [RACK.x, RACK.y - 0.025, 0],
    top: HOUSE.teakPale,
  });

  for (const side of SIDES) {
    m.bar(
      [RACK.x + 0.1, 0.72, side * 0.12],
      [RACK.x, RACK.y - 0.04, side * 0.4],
      0.035,
      HOUSE.steelDark
    );
    m.box([0.76, 0.12, 0.04], HOUSE.teakDark, {
      at: [RACK.x, RACK.y + 0.03, side * 0.53],
    });
  }

  m.box([0.04, 0.2, 1.06], HOUSE.teakDark, {
    at: [RACK.x - 0.36, RACK.y + 0.06, 0],
  });
};

const rider = (m: Mesher) => {
  m.group({ at: [-0.12, 0.98, 0], turn: [0, PI / 2, 0] }, () => {
    m.ball(1, DUCK, {
      at: [0, 0.3, -0.02],
      rings: 7,
      scale: [0.27, 0.31, 0.32],
      sides: 12,
    });
    m.ball(1, DUCK, {
      at: [0, 0.38, -0.34],
      rings: 4,
      scale: [0.13, 0.08, 0.16],
      sides: 8,
      turn: [0.6, 0, 0],
    });
    m.ball(0.255, DUCK, { at: [0, 0.74, 0.04], rings: 7, sides: 12 });
    m.ball(1, BILL, {
      at: [0, 0.68, 0.3],
      rings: 4,
      scale: [0.13, 0.045, 0.13],
      sides: 9,
    });
    m.lathe(
      [
        [0.285, 0],
        [0.29, 0.1],
        [0.22, 0.24],
        [0.1, 0.3],
        [0, 0.31],
      ],
      14,
      HOUSE.bone,
      {
        at: [0, 0.79, 0.02],
        paint: (_, round) =>
          Math.abs(round - 0.5) < 0.08 || round < 0.08 || round > 0.92
            ? HOUSE.blueDark
            : HOUSE.bone,
        turn: [-0.1, 0, 0],
      }
    );
    m.lathe(
      [
        [0.29, 0],
        [0.291, 0.04],
      ],
      14,
      HOUSE.blueDark,
      { at: [0, 0.78, 0.02], isOpen: true, turn: [-0.1, 0, 0] }
    );

    for (const side of SIDES) {
      m.ball(0.034, 0x2a_22_28, {
        at: [side * 0.12, 0.76, 0.265],
        rings: 3,
        sides: 7,
      });
      m.bar([side * 0.22, 0.46, 0.06], [side * 0.32, 0.36, 0.34], 0.075, DUCK, {
        end: 0.06,
      });
      m.bar([side * 0.16, 0.1, 0.1], [side * 0.2, -0.34, 0.26], 0.05, BILL);
      m.box([0.14, 0.05, 0.24], BILL, { at: [side * 0.21, -0.38, 0.32] });
    }
  });
};

const wheel = (m: Mesher) => {
  m.lathe(
    [
      [WHEEL - 0.1, -0.05],
      [WHEEL, -0.05],
      [WHEEL, 0.05],
      [WHEEL - 0.1, 0.05],
    ],
    18,
    HOUSE.char,
    { turn: ACROSS }
  );
  m.cyl(0.09, 0.14, HOUSE.steel, { sides: 9, turn: ACROSS });

  for (let spoke = 0; spoke < 3; spoke += 1) {
    m.box([WHEEL * 1.6, 0.045, 0.03], HOUSE.steel, {
      turn: [0, 0, (spoke * PI) / 3],
    });
  }
};

const goneAt = (gone: number) => {
  if (gone < AT.up || gone >= AT.down) {
    return 0;
  }

  if (gone < AT.gone) {
    return clamp((gone - AT.up) / (AT.gone - AT.up), 0, 1) ** 2;
  }

  return gone < AT.back
    ? null
    : -((1 - clamp((gone - AT.back) / (AT.down - AT.back), 0, 1)) ** 2);
};

const puffAt = (gone: number, index: number) => {
  const part = clamp((gone - 0.1 - index * 0.17) / 1.1, 0, 1);

  const large =
    part <= 0 || part >= 1 ? 0.0001 : Math.sin(part * PI) * 0.2 + 0.0001;

  return {
    at: [-1.1 - part * 0.7, 0.36 + part * 0.5, 0.22],
    size: [large, large, large],
    turn: [0, 0, 0],
  } satisfies Put;
};

const rearsAt = (gone: number) =>
  0.24 * Math.sin(clamp((gone - AT.up) / 1.5, 0, 1) * PI);

const ridden = (since: number, { bay, site }: House, { out }: Now) => {
  const gone = since - RIDE.boards;
  const isAway = gone >= 0 && gone < RIDE.away;
  const part = goneAt(isAway ? gone : -1);
  const at = [bay.x, DEEP, bay.z] satisfies Vec3;
  const [x, y, z] = at;

  const reach = (side: number) =>
    Math.max(1, out(at, [side * LONG, 0, 0], WIDE)) * LONG;

  const far = part === null ? 0 : part * reach(part < 0 ? -1 : 1);
  const comes = far < 0 ? smooth(0.4, 4.4, -far) : 0;
  const off = comes * (site.street.ride - STREET.lane);
  const rears = isAway ? rearsAt(gone) : 0;

  return {
    at: [x + far, y + rears * 0.72, z + off],
    halos: [
      {
        at: [0.72, 1.17, 0],
        hex: 0xff_e4_a0,
        power: 0.55,
        size: 1.3,
      },
    ],
    isLoaded: gone < AT.gone,
    isSeen: part !== null,
    parts: [
      ...AXLES.map(
        (axle) =>
          ({
            at: [axle, WHEEL, 0],
            turn: [0, 0, -far / WHEEL],
          }) satisfies Put
      ),
      ...Array.from({ length: PUFFS }, (_, index) =>
        puffAt(isAway ? gone : -1, index)
      ),
    ],
    shade: { at: [x + far, DEEP, z + off], power: 0.5, size: [1.7, 0.62] },
    turn: [0, far < 0 ? 0.5 * Math.sin(comes * PI) : 0, rears],
  } satisfies Ridden;
};

/** The motorbike of the house, which takes merged work down the street and comes back for more. */
export const motorbike = (atlas: HouseAtlas) =>
  ({
    ...RIDE,
    ridden,
    geometry: () => {
      const m = createMesher(atlas.white);

      frame(m);
      rack(m);
      rider(m);
      m.bar([0.05, 0.3, 0.16], [-0.06, 0.02, 0.34], 0.03, HOUSE.steelDark);

      for (const index of AXLES.keys()) {
        m.part(index + 1, () => {
          wheel(m);
        });
      }

      for (let index = 0; index < PUFFS; index += 1) {
        m.part(AXLES.length + 1 + index, () => {
          m.ball(1, both(0xf4_f4_f4, 0xb8_c0_c4), {
            glow: 0.2,
            rings: 4,
            sides: 8,
          });
        });
      }

      return m.build();
    },
    loadAt: (index) =>
      [
        RACK.x,
        RACK.y + (Math.floor(index / 2) % 4) * 0.27,
        (index % 2) * 0.46 - 0.23,
      ] satisfies Vec3,
    parts: AXLES.length + PUFFS,
  }) satisfies Ride<House>;
