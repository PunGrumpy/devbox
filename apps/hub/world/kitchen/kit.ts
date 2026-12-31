import type { Vec2, Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/kitchen/atlas";
import { HOUSE } from "@/world/kitchen/palette";
import { both } from "@/world/town/ink";
import { movedBy } from "@/world/town/kit";
import type { Kit, Motion } from "@/world/town/kit";
import { signsWith } from "@/world/town/signs";

const { PI } = Math;
const WARM = 0xff_dc_9c;
const STEAM = both(0xff_ff_ff, 0xd4_dc_e0);

const CURL = 7;

const swell = (at: number) => 0.12 + Math.sin(at * PI) ** 0.8;

interface Steam {
  readonly count: number;
  readonly high: number;
  readonly size: number;
}

const rises = (part: number, high: number) =>
  (({ idle }) => {
    const at = (idle * 0.24 + part) % 1;
    const wide = Math.max(0.001, Math.sin(at * PI) ** 0.7);

    return {
      off: [Math.sin(at * 3 + part * 9) * 0.1, at * high * 0.75, 0],
      size: [wide, 0.5 + at * 0.6, wide],
      turn: [0, 0.42, 0],
    };
  }) satisfies Motion;

/** What the restaurant is built with: what every town has, and what one finds in a kitchen. */
export const createHouseKit = (kit: Kit, atlas: HouseAtlas) => {
  const { m } = kit;

  const stool = ([x, y, z]: Vec3, ink: number, high = 0.42) => {
    m.group({ at: [x, y, z] }, () => {
      m.cyl(0.25, 0.07, ink, {
        at: [0, high - 0.035, 0],
        end: 0.22,
        sides: 12,
      });

      for (const turn of [0.785, 2.356, 3.927, 5.498]) {
        const [across, front] = [Math.sin(turn), Math.cos(turn)];

        m.bar(
          [across * 0.26, 0, front * 0.26],
          [across * 0.18, high - 0.05, front * 0.18],
          0.045,
          ink,
          { sides: 4 }
        );
      }

      m.lathe(
        [
          [0.232, high * 0.42],
          [0.222, high * 0.55],
        ],
        12,
        ink,
        { isOpen: true }
      );
    });
  };

  return {
    ...kit,
    ...signsWith(kit, atlas, { edge: HOUSE.blueDeep, glass: HOUSE.bluePale }),
    atlas,
    pool: (at: Vec2, radius: number, power = 0.6) => {
      kit.lamp(at, radius, WARM, power);
    },
    steam: ([x, y, z]: Vec3, { count, high, size }: Steam) => {
      const curl = (at: number) =>
        [Math.sin(at * PI * 2) * size * 0.8, at * high * 0.6, 0] satisfies Vec3;

      for (let index = 0; index < count; index += 1) {
        const off = (index - (count - 1) / 2) * size * 2.4;

        kit.mover(rises(index / count, high), [x + off, y, z], () => {
          for (let step = 0; step < CURL; step += 1) {
            const [from, to] = [step / CURL, (step + 1) / CURL];

            m.bar(curl(from), curl(to), size * 0.44 * swell(from), STEAM, {
              end: size * 0.44 * swell(to),
              glow: 0.5,
              sides: 6,
            });
          }
        });
      }
    },
    stool,
  };
};

export type HouseKit = ReturnType<typeof createHouseKit>;

/** Builds something round its own middle, which stands at `at`, `size` times as large as it is made. */
export const shifted = (
  kit: HouseKit,
  at: Vec3,
  make: (own: HouseKit) => void,
  size = 1
) => {
  const [x, y, z] = at;

  const own = {
    ...movedBy(kit, at),
    mover: (motion, [right, up, front], build) => {
      const pivot = [
        x + right * size,
        y + up * size,
        z + front * size,
      ] satisfies Vec3;

      kit.mover(motion, pivot, () => {
        kit.m.group({ at: [-x / size, -y / size, -z / size] }, build);
      });
    },
  } satisfies Kit;

  kit.m.group({ at, size }, () => {
    make(createHouseKit(own, kit.atlas));
  });
};
