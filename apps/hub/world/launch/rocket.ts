import { clamp, smooth } from "@/world/engine/motion";
import type { Now, Vec3 } from "@/world/engine/types";
import type { PortAtlas } from "@/world/launch/atlas";
import { PORT } from "@/world/launch/palette";
import { LIFT, PAD, ROCKET } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import type { Put, Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;

/** How long it is away, and how long it waits for more work before that. */
export const RIDE = { away: 15, boards: 2.6 } as const;

/** What happens when, in seconds from when the lift goes up. */
export const AT = {
  back: 9,
  down: 12.6,
  gone: 8.5,
  lifts: 4.3,
  shut: 3.9,
  up: 2.4,
} as const;

const FOOT = PAD.y + 0.02;
const NECK = 5.9;
const RIM = 0.88;
const OPEN = 1.15;
const WAY = [ROCKET[0] - LIFT[0], ROCKET[1] - LIFT[1]] as const;
const TURN = Math.atan2(...WAY);
const HIDDEN = 2.75;
const STARTS = 1.8;
const WIDE = 4.4;

const fin = (m: Mesher) => {
  const outline = [
    [0.7, 0.9],
    [1.32, -0.02],
    [1.62, -0.02],
    [1.62, 0.7],
    [0.9, 2.4],
  ] as const;

  for (const side of [-1, 1]) {
    const seen = outline.map(([x, y]) => [x, y, side * 0.08] satisfies Vec3);

    m.face(side > 0 ? seen : seen.toReversed(), PORT.navy);
  }

  for (const [index, [x, y]] of outline.entries()) {
    const [toX, toY] = outline[(index + 1) % outline.length] ?? [0, 0];

    m.face(
      [
        [x, y, -0.08],
        [toX, toY, -0.08],
        [toX, toY, 0.08],
        [x, y, 0.08],
      ],
      index === 2 || index === 3 ? PORT.orange : PORT.navyDark
    );
  }

  m.box([0.52, 0.08, 0.36], PORT.steelDark, { at: [1.46, 0.02, 0] });
};

const booster = (m: Mesher, atlas: PortAtlas) => {
  m.lathe(
    [
      [0.52, 0.28],
      [0.4, 0.62],
      [0.3, 0.96],
    ],
    18,
    PORT.steelDark,
    { isOpen: true }
  );
  m.lathe(
    [
      [0.3, 0.96],
      [0.52, 0.28],
    ],
    18,
    PORT.coal,
    { isOpen: true, scale: [0.98, 1, 0.98] }
  );
  m.lathe(
    [
      [0.5, 0.84],
      [0.8, 1],
      [0.92, 1.5],
      [0.98, 2.6],
      [0.98, 4.2],
      [0.94, 5.2],
      [RIM, NECK],
    ],
    26,
    PORT.bone
  );

  for (const [y, r, wide, ink] of [
    [1.2, 0.87, 0.2, PORT.steelDark],
    [2.5, 0.985, 0.16, PORT.navy],
    [2.74, 0.985, 0.1, PORT.orange],
    [5.5, 0.93, 0.34, PORT.navy],
  ] as const) {
    m.cyl(r, wide, ink, { at: [0, y, 0], isOpen: true, sides: 26 });
  }

  m.cyl(RIM - 0.02, 0.04, PORT.steelDark, {
    at: [0, NECK - 0.02, 0],
    sides: 26,
    top: PORT.coal,
  });

  for (let index = 0; index < 4; index += 1) {
    m.group({ turn: [0, 0.366 + (index * PI) / 2, 0] }, () => {
      fin(m);
    });
  }

  m.group({ turn: [0, -0.5, 0] }, () => {
    m.cyl(0.42, 0.12, PORT.steel, {
      at: [0, 4.2, 0.95],
      sides: 20,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.32, 0.14, PORT.lit, {
      at: [0, 4.2, 0.955],
      glow: 0.7,
      sides: 20,
      turn: [PI / 2, 0, 0],
    });

    for (const side of [-1, 1]) {
      m.ball(0.045, PORT.coal, {
        at: [side * 0.1, 4.14, 1.03],
        rings: 4,
        scale: [1, 1.3, 0.5],
        sides: 7,
      });
    }

    m.sign(0.84, 0.84, atlas.picture("tick"), { at: [0, 3.36, 1] });
  });
};

const nose = (m: Mesher) => {
  m.lathe(
    [
      [RIM, 0],
      [0.87, 0.36],
      [0.76, 1],
      [0.54, 1.66],
      [0.26, 2.2],
      [0.1, 2.4],
    ],
    26,
    PORT.orange,
    { isOpen: true }
  );
  m.lathe(
    [
      [0.1, 2.4],
      [0.5, 1.6],
      [0.84, 0.3],
      [RIM - 0.02, 0],
    ],
    20,
    PORT.navyDark,
    { isOpen: true, scale: [0.97, 0.97, 0.97] }
  );
  m.cyl(RIM + 0.02, 0.1, PORT.orangeDark, {
    at: [0, 0.07, 0],
    isOpen: true,
    sides: 26,
  });
  m.ball(0.13, PORT.bone, { at: [0, 2.48, 0], rings: 5, sides: 10 });
};

const flame = (m: Mesher) => {
  for (const [r, long, ink] of [
    [0.44, 1.9, PORT.amber],
    [0.28, 1.25, 0xff_f6_d8],
  ] as const) {
    m.lathe(
      [
        [0, -long],
        [r * 0.6, -long * 0.62],
        [r, -long * 0.24],
        [r * 0.7, 0],
      ],
      12,
      ink,
      { shine: 1 }
    );
  }
};

const rocketOf = (atlas: PortAtlas) => {
  const m = createMesher(atlas.white, { glow: 0.12 });

  m.box([0.86, 0.06, 0.92], PORT.steelDark, { at: [0, 0.03, 0], bevel: 0.01 });
  m.box([0.86, 0.065, 0.08], PORT.amber, { at: [0, 0.032, 0.43] });
  m.part(1, () => {
    booster(m, atlas);
  });
  m.part(2, () => {
    nose(m);
  });
  m.part(3, () => {
    flame(m);
  });

  return m.build();
};

const heightAt = (gone: number, high: number) => {
  if (gone < AT.lifts || gone >= AT.down) {
    return 0;
  }

  return gone < (AT.gone + AT.back) / 2
    ? high * clamp((gone - AT.lifts) / (AT.gone - AT.lifts), 0, 1) ** STARTS
    : high *
        (1 - clamp((gone - AT.back) / (AT.down - AT.back), 0, 1)) ** STARTS;
};

/** How far the rocket is up at a moment, how hard it burns, and whether anything of it is to be seen. */
export const flownAt = (gone: number, high: number) => {
  const burns =
    smooth(AT.lifts - 0.5, AT.lifts, gone) * (1 - smooth(8, AT.gone, gone));

  const brakes =
    smooth(AT.back, AT.back + 0.4, gone) *
    (1 - smooth(AT.down - 0.1, AT.down + 0.3, gone));

  return {
    burn: Math.max(burns, brakes * 0.8),
    isSeen: gone < AT.gone || gone >= AT.back,
    y: heightAt(gone, high),
  };
};

/** How high it has to go to be out of the picture, for a pad that is `at` a point. */
export const highFor = ({ out }: Now, [x, z]: readonly [number, number]) =>
  16 * Math.max(1, out([x, FOOT + 3, z], [0, 16, 0], WIDE));

const carriedTo = (gone: number, y: number) => {
  const [x, z] = WAY;
  const top = NECK + 0.02 + Math.max(y, 0);

  if (gone >= AT.down) {
    const back = 1 - smooth(AT.down + 0.1, AT.down + 0.7, gone);
    const low = 1 - smooth(AT.down + 0.7, RIDE.away, gone);

    return [x * back, NECK * low, z * back] satisfies Vec3;
  }

  const up = smooth(0, AT.up, gone);
  const over = smooth(AT.up, AT.up + 0.8, gone);

  return [x * over, up * top, z * over] satisfies Vec3;
};

const noseAt = (gone: number) => {
  const tilt =
    OPEN * smooth(1.3, 2.3, gone) * (1 - smooth(AT.up + 0.8, AT.shut, gone));

  const isNew = gone >= AT.back;

  const sunk = isNew
    ? HIDDEN * (1 - smooth(AT.down + 0.75, AT.down + 1.8, gone))
    : 0;

  return { sunk, tilt };
};

const ridden = (since: number, { bay }: Yard, now: Now) => {
  const { idle } = now;
  const away = since - RIDE.boards;
  const gone = away >= 0 && away < RIDE.away ? away : 0;
  const [right, front] = [bay.x + ROCKET[0], bay.z + ROCKET[1]];
  const high = gone > 0 ? highFor(now, [right, front]) : 0;
  const { burn, isSeen, y } = flownAt(gone, high);
  const [toX, up, toZ] = carriedTo(gone, y);
  const home = [bay.x + LIFT[0], FOOT, bay.z + LIFT[1]] as const;
  const at = [home[0] + toX, home[1] + up, home[2] + toZ] satisfies Vec3;
  const shakes = burn * (1 - smooth(0.4, 3, y));
  const x = right - at[0] + shakes * 0.025 * Math.sin(idle * 61);
  const low = FOOT + y - at[1];
  const z = front - at[2] + shakes * 0.025 * Math.cos(idle * 47);
  const { sunk, tilt } = noseAt(gone);
  const hinge = RIM * Math.sin(tilt);
  const over = RIM * (1 - Math.cos(tilt));
  const flicker = 1 + 0.13 * Math.sin(idle * 43) + 0.08 * Math.sin(idle * 71);
  const size = Math.max(0.001, burn);

  return {
    at,
    isSeen,
    halos: [
      {
        at: [x, low - 0.2, z],
        hex: 0xff_d0_80,
        power: burn * 0.9,
        size: 6.5,
      },
      { at: [x, low + 0.1, z], hex: 0xff_f0_d0, power: burn, size: 2.6 },
    ],
    isLoaded: gone < AT.gone,
    parts: [
      { at: [x, low, z], turn: [0, 0, 0] },
      {
        at: [
          x + Math.sin(TURN) * over,
          low + NECK - sunk + hinge,
          z + Math.cos(TURN) * over,
        ],
        turn: [tilt, TURN, 0],
      },
      {
        at: [x, low + 0.42, z],
        size: [size, size * flicker, size],
        turn: [0, 0, 0],
      },
    ] satisfies readonly Put[],
    shade: {
      at: [right, PAD.y, front],
      power: 0.6 / (1 + y * 0.8),
      size: [1.9 + y * 0.2, 1.8 + y * 0.2],
    },
    turn: [0, 0, 0],
  } satisfies Ridden;
};

/**
 * How merged work leaves the launch site: up the tower on the lift, into the nose of the rocket, and away.
 * The lower part comes back down to the pad, and a new nose comes up out of it for the next.
 */
export const rocket = (atlas: PortAtlas) =>
  ({
    ...RIDE,
    ridden,
    geometry: () => rocketOf(atlas),
    loadAt: (index) => [
      0,
      0.06 + Math.floor(index / 2) * 0.35,
      index % 2 === 0 ? -0.22 : 0.22,
    ],
    parts: 3,
  }) satisfies Ride<Yard>;
