import { clamp, smooth } from "@/world/engine/motion";
import type { Now, Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/hq/atlas";
import type { House } from "@/world/hq/house";
import { HOUSE } from "@/world/hq/palette";
import { alongOf, tubeOf } from "@/world/hq/tube";
import { createMesher } from "@/world/town/mesher";
import type { Put, Ridden, Ride } from "@/world/town/trade";

const RIDE = { away: 9, boards: 2 };
const SHOT = { from: 0.25, to: 1.75 };
const FLIGHT = { from: 1.7, to: 7.2 };
const NEXT = { from: 7.4, to: 8.6 };

const NOWHERE = {
  at: [0, 0, 0],
  size: [1e-4, 1e-4, 1e-4],
  turn: [0, 0, 0],
} satisfies Put;

const geometryOf = (atlas: HouseAtlas) => {
  const m = createMesher(atlas.white);

  m.part(1, () => {
    m.cyl(0.2, 0.42, HOUSE.teal, { shine: 0.35, sides: 12 });

    for (const side of [-1, 1]) {
      m.cyl(0.225, 0.07, HOUSE.brass, { at: [0, side * 0.2, 0], sides: 12 });
    }

    m.sign(0.22, 0.22, atlas.label("✓"), { at: [0, 0, 0.205], glow: 0.8 });
  });
  m.part(2, () => {
    const [nose, tail] = [0.95, -0.62];
    const fold = [0, -0.26, tail] satisfies Vec3;

    for (const side of [-1, 1]) {
      const wing = [
        [0, 0.02, nose],
        [side * 0.05, 0.03, tail],
        [side * 0.66, 0.1, tail - 0.04],
      ] satisfies readonly Vec3[];

      const keel = [
        [0, 0.02, nose],
        fold,
        [side * 0.05, 0.03, tail],
      ] satisfies readonly Vec3[];

      for (const [corners, ink] of [
        [wing, HOUSE.paper],
        [keel, 0xc4_dc_f0],
      ] as const) {
        m.face(corners, ink, { glow: 0.75 });
        m.face(corners.toReversed(), ink, { glow: 0.6 });
      }
    }

    m.sign(0.26, 0.26, atlas.label("✓"), {
      at: [0.26, 0.085, -0.38],
      glow: 0.9,
      turn: [-Math.PI / 2, 0, 0.1],
    });
  });

  return m.build();
};

const bezier = (points: readonly [Vec3, Vec3, Vec3, Vec3], part: number) => {
  const left = 1 - part;

  const shares = [
    left ** 3,
    3 * left * left * part,
    3 * left * part * part,
    part ** 3,
  ];

  const at = (axis: 0 | 1 | 2) =>
    points.reduce(
      (sum, point, index) => sum + point[axis] * (shares[index] ?? 0),
      0
    );

  return [at(0), at(1), at(2)] satisfies Vec3;
};

const flightOf = (house: House) => {
  const { inner, tall, w } = house;
  const start = tubeOf(house).at(-1) ?? [0, 0, 0];

  return [
    start,
    [w + 1.2, tall + 2.2, start[2] + 6.5],
    [inner.x + inner.w * 0.2, tall + 0.6, start[2] + 5.4],
    [inner.x - 1.5, tall + 5.6, start[2] - 7],
  ] satisfies readonly [Vec3, Vec3, Vec3, Vec3];
};

const flownAt = (house: House, gone: number) => {
  const part = (gone - FLIGHT.from) / (FLIGHT.to - FLIGHT.from);

  if (part <= 0 || part >= 1) {
    return NOWHERE;
  }

  const way = flightOf(house);
  const eased = part * (0.62 + 0.38 * part);
  const at = bezier(way, eased);
  const next = bezier(way, eased + 0.01);
  const later = bezier(way, eased + 0.06);

  const [x, y, z] = [next[0] - at[0], next[1] - at[1], next[2] - at[2]];

  const yaw = Math.atan2(x, z);
  const yawThen = Math.atan2(later[0] - next[0], later[2] - next[2]);
  const bank = Math.atan2(Math.sin(yawThen - yaw), Math.cos(yawThen - yaw));
  const size = 1.25 * smooth(0, 0.07, part) * (1 - smooth(0.88, 1, part));

  return {
    at: [at[0], at[1] + Math.sin(gone * 2.4) * 0.07, at[2]],
    size: [size, size, size],
    turn: [
      -Math.atan2(y, Math.hypot(x, z)),
      yaw,
      clamp(-bank * 2.2, -0.7, 0.7),
    ],
  } satisfies Put;
};

const shotAt = (house: House, gone: number) => {
  const way = tubeOf(house);

  if (gone < SHOT.to) {
    const part = clamp((gone - SHOT.from) / (SHOT.to - SHOT.from), 0, 1);

    return {
      at: alongOf(way, part ** 1.7),
      turn: [-0.25 * (1 - part), 0, 0],
    } satisfies Put;
  }

  if (gone < NEXT.from) {
    return NOWHERE;
  }

  return {
    at: alongOf(way, (1 - smooth(NEXT.from, NEXT.to, gone)) * 0.3),
    turn: [-0.25, 0, 0],
  } satisfies Put;
};

const ridden = (since: number, house: House, { idle }: Now) => {
  const { bay } = house;
  const gone = since - RIDE.boards;
  const isAway = gone >= 0 && gone < RIDE.away;
  const canister = shotAt(house, isAway ? gone : RIDE.away);
  const plane = isAway ? flownAt(house, gone) : NOWHERE;
  const isShot = isAway && gone > SHOT.from && gone < SHOT.to;

  return {
    at: [0, 0, 0],
    halos: [
      {
        at: canister.at,
        hex: 0x8c_f0_d0,
        power: isShot ? 0.9 : 0.34 + 0.06 * Math.sin(idle * 1.8),
        size: isShot ? 2.6 : 1.3,
      },
      {
        at: plane.at,
        hex: 0xff_f0_c8,
        power: plane === NOWHERE ? 0 : 0.5,
        size: 2.6,
      },
    ],
    isLoaded: gone < SHOT.from,
    isSeen: true,
    parts: [canister, plane],
    shade: { at: [bay.x, 0, bay.z], power: 0, size: [0.4, 0.4] },
    turn: [0, 0, 0],
  } satisfies Ridden;
};

/**
 * How merged work leaves the headquarters: in a canister up the glass tube beside the house, and from the
 * roof as a paper plane, past the sign and away over the city.
 */
export const plane = (atlas: HouseAtlas) =>
  ({
    ...RIDE,
    geometry: () => geometryOf(atlas),
    loadAt: (index) => [0, 0.55 + index * 0.2, 0.2],
    parts: 2,
    ridden,
  }) satisfies Ride<House>;
