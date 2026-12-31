import { DEEP, REST } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import type { Piece } from "@/world/town/kit";

const HIGH = 0.72;

const table = ({ m }: HouseKit) => {
  m.cyl(0.52, 0.07, HOUSE.marble, {
    at: [0, HIGH - 0.035, 0],
    sides: 20,
    top: HOUSE.white,
  });
  m.cyl(0.53, 0.04, HOUSE.steelDark, { at: [0, HIGH - 0.09, 0], sides: 20 });
  m.cyl(0.07, HIGH - 0.1, HOUSE.blueDeep, {
    at: [0, (HIGH - 0.1) / 2, 0],
    sides: 7,
  });
  m.cyl(0.32, 0.07, HOUSE.blueDeep, { at: [0, 0.05, 0], end: 0.2, sides: 12 });
};

const caddy = ({ m }: HouseKit) => {
  m.box([0.34, 0.05, 0.24], HOUSE.steel, { at: [0, 0.03, 0] });

  for (const [x, z, ink] of [
    [-0.08, -0.05, HOUSE.amber],
    [0.08, -0.05, 0x8c_5c_34],
    [-0.08, 0.06, HOUSE.bone],
    [0.08, 0.06, HOUSE.leaf],
  ] as const) {
    m.cyl(0.055, 0.14, HOUSE.glaze, { at: [x, 0.11, z], sides: 8, top: ink });
  }
};

const roll = ({ m }: HouseKit) => {
  m.cyl(0.13, 0.24, HOUSE.blue, { at: [0, 0.12, 0], sides: 12 });
  m.cyl(0.07, 0.1, HOUSE.white, { at: [0, 0.28, 0], end: 0.02, sides: 7 });
};

/** The marble tables where two of a machine rest, with what stands on every one of them. */
export const restPieces = ({ seats, site }: House) => {
  const names = seats.size === 0 ? ["nobody"] : [...seats.keys()];

  return names.flatMap((name, at) => {
    const spot = site.rests[at];

    if (spot === undefined) {
      return [];
    }

    const { x, z } = spot;

    return [
      {
        build: (kit) => {
          kit.blot([x, z], [3, 1.5], 0.36, DEEP);
          shifted(kit, [x, DEEP, z], (own) => {
            table(own);

            for (const side of [-1, 1]) {
              own.stool(
                [side * REST.side, 0, -0.08],
                (at + (side > 0 ? 1 : 0)) % 2 === 0 ? HOUSE.amber : HOUSE.blue,
                REST.high + 0.02
              );
            }

            shifted(own, [-0.14, HIGH, -0.22], caddy);
            shifted(own, [0.2, HIGH, -0.18], roll);
            own.pool([0, 0.2], 1.9, 0.5);
          });
        },
        d: 1.1,
        key: `rest:${name}`,
        w: REST.w,
        x: x - REST.w / 2,
        z: z - 0.55,
      } satisfies Piece<HouseKit>,
    ];
  });
};
