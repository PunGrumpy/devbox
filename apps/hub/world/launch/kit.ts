import type { Vec2, Vec3 } from "@/world/engine/types";
import type { PortAtlas } from "@/world/launch/atlas";
import { PORT } from "@/world/launch/palette";
import { shade } from "@/world/town/ink";
import { movedBy } from "@/world/town/kit";
import type { Kit } from "@/world/town/kit";
import type { Glow } from "@/world/town/mesher";
import { signsWith } from "@/world/town/signs";

const { PI } = Math;
const COOL = 0xdc_ec_ff;

interface Arch extends Glow {
  readonly a: number;
  readonly b: number;
  readonly from: number;
  readonly ink: number;
  readonly isGlass?: boolean;
  readonly steps?: number;
  readonly thick?: number;
  readonly to: number;
}

interface Flagged extends Glow {
  readonly ink: number;
  readonly y?: number;
}

const FLAT = 0.72;

const archAt = (a: number, b: number, part: number) => {
  const turn = PI * (1 - part);
  const [across, up] = [Math.cos(turn), Math.sin(turn)];

  return [
    Math.sign(across) * Math.abs(across) ** FLAT * a,
    up ** FLAT * b,
  ] satisfies Vec2;
};

/** What the launch site is built with: what every town has, and what one finds by a pad. */
export const createPortKit = (kit: Kit, atlas: PortAtlas) => {
  const { m } = kit;

  const ground = (
    points: readonly Vec2[],
    { ink, y = 0.012, ...look }: Flagged
  ) => {
    m.face(
      points.map(([x, z]) => [x, y, z] satisfies Vec3),
      ink,
      look
    );
  };

  return {
    ...kit,
    ...signsWith(kit, atlas, { edge: PORT.navyDark, glass: PORT.glass }),
    atlas,
    arch: ({
      a,
      b,
      from,
      glow,
      ink,
      isGlass,
      steps = 14,
      thick = 0.12,
      to,
    }: Arch) => {
      const outer = Array.from({ length: steps + 1 }, (_, step) =>
        archAt(a, b, step / steps)
      );

      const inner = Array.from({ length: steps + 1 }, (_, step) =>
        archAt(a - thick, b - thick, step / steps)
      );

      for (let step = 0; step < steps; step += 1) {
        const [x0, y0] = outer[step] ?? [0, 0];
        const [x1, y1] = outer[step + 1] ?? [0, 0];

        if (isGlass === true) {
          m.face(
            [
              [x0, y0, to],
              [x1, y1, to],
              [x1, y1, from],
              [x0, y0, from],
            ],
            ink,
            { clear: 0.86, glow: 0.12 }
          );

          continue;
        }

        const [u0, v0] = inner[step] ?? [0, 0];
        const [u1, v1] = inner[step + 1] ?? [0, 0];

        m.face(
          [
            [x0, y0, to],
            [x1, y1, to],
            [x1, y1, from],
            [x0, y0, from],
          ],
          shade(ink, step % 2 === 0 ? 1 : 0.95),
          { glow }
        );
        m.face(
          [
            [u1, v1, to],
            [u0, v0, to],
            [u0, v0, from],
            [u1, v1, from],
          ],
          shade(ink, 0.72),
          { glow }
        );
        m.face(
          [
            [x0, y0, to],
            [u0, v0, to],
            [u1, v1, to],
            [x1, y1, to],
          ],
          shade(ink, 1.06),
          { glow }
        );
      }
    },
    ground,
    mast: ([x, z]: Vec2, high: number, turn: number) => {
      m.cyl(0.2, 0.16, PORT.steelDark, { at: [x, 0.08, z], sides: 8 });
      m.cyl(0.075, high, PORT.steel, { at: [x, high / 2, z], sides: 6 });
      m.group({ at: [x, high, z], turn: [0, turn, 0] }, () => {
        m.box([1.2, 0.76, 0.12], PORT.navy, {
          at: [0, 0.2, 0],
          bevel: 0.03,
          turn: [0.3, 0, 0],
        });

        for (const [at, up] of [
          [-0.3, 0.36],
          [0.3, 0.36],
          [-0.3, 0.03],
          [0.3, 0.03],
        ] as const) {
          m.cyl(0.15, 0.08, PORT.white, {
            at: [at, up, 0.08],
            shine: 0.75,
            sides: 9,
            turn: [PI / 2 + 0.3, 0, 0],
          });
        }
      });
      kit.halo([x + Math.sin(turn) * 0.2, high + 0.2, z + 0.2], 2.6, COOL, 0.5);
    },
    pool: (at: Vec2, radius: number, power = 0.6) => {
      kit.lamp(at, radius, COOL, power);
    },
  };
};

export type PortKit = ReturnType<typeof createPortKit>;

/** Builds something round its own middle, which stands at `at`. */
export const shifted = (
  kit: PortKit,
  at: Vec3,
  make: (own: PortKit) => void
) => {
  kit.m.group({ at }, () => {
    make(createPortKit(movedBy(kit, at), kit.atlas));
  });
};
