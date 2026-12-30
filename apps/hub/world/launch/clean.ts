import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { WORDS } from "@/world/launch/words";
import { BENCH, ROOM } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import { shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WALL = 0.5;

const vault = ({ arch, m }: PortKit, wide: number) => {
  const a = ROOM.d / 2 - 0.1;
  const b = ROOM.high - WALL;
  const ribs = Math.max(3, Math.round(wide / 1.5) + 1);

  m.group({ at: [0, WALL, 0], turn: [0, PI / 2, 0] }, () => {
    arch({
      a: a - 0.04,
      b: b - 0.04,
      from: -wide / 2,
      ink: PORT.glass,
      isGlass: true,
      to: wide / 2,
    });

    for (let rib = 0; rib < ribs; rib += 1) {
      const at = -wide / 2 + 0.06 + ((wide - 0.12) * rib) / (ribs - 1);
      const isEnd = rib === 0 || rib === ribs - 1;

      arch({
        a,
        b,
        from: at - (isEnd ? 0.08 : 0.04),
        ink: isEnd ? PORT.navy : PORT.steel,
        thick: isEnd ? 0.16 : 0.09,
        to: at + (isEnd ? 0.08 : 0.04),
      });
    }
  });

  m.box([wide, 0.1, 0.12], PORT.steel, { at: [0, ROOM.high - 0.02, 0] });
};

const bench = ({ halo, lamp, m }: PortKit, wide: number, z: number) => {
  const { high } = BENCH;

  m.box([wide, 0.12, 1.42], PORT.white, {
    at: [0, high - 0.06, z],
    bevel: 0.03,
    glow: 0.35,
  });
  m.box([wide - 0.5, high - 0.12, 0.8], PORT.steel, {
    at: [0, (high - 0.12) / 2, z],
  });
  m.box([wide - 0.6, 0.08, 0.36], PORT.white, {
    at: [0, ROOM.high - 0.42, z],
    shine: 0.9,
  });
  m.box([wide - 0.5, 0.06, 0.46], PORT.navy, { at: [0, ROOM.high - 0.35, z] });

  for (const side of [-1, 1]) {
    m.bar(
      [side * (wide / 2 - 0.8), ROOM.high - 0.34, z],
      [side * (wide / 2 - 0.8), ROOM.high - 0.05, z],
      0.03,
      PORT.steel
    );
    halo([side * wide * 0.25, ROOM.high - 0.5, z], 2.4, 0xe4_f4_ff, 0.4);
  }

  lamp([0, z], 3.2, 0xe4_f4_ff, 0.8);
};

/** The clean room, with a bench under a lamp for every pull request, and glass all round it. */
export const cleanPiece = ({ site }: Yard) => {
  const { room } = site;

  return {
    build: (kit) => {
      shifted(kit, [room.x + room.w / 2, 0, room.z + ROOM.d / 2], (own) => {
        const { m, written } = own;
        const { w } = room;

        own.blot([0, 0.1], [w + 1.2, ROOM.d + 1.2], 0.4);
        m.box([w, 0.08, ROOM.d], shade(PORT.bone, 0.9), {
          at: [0, 0.04, 0],
          bevel: 0.02,
        });

        for (const side of [-1, 1]) {
          m.box([w, WALL, 0.14], PORT.wall, {
            at: [0, WALL / 2, side * (ROOM.d / 2 - 0.1)],
            front: PORT.wall,
            top: PORT.navy,
          });
        }

        m.box([0.14, WALL, ROOM.d - 0.2], PORT.wall, {
          at: [-w / 2 + 0.07, WALL / 2, 0],
          top: PORT.navy,
        });
        bench(own, w - 0.7, 0);
        vault(own, w);
        m.box([2.5, 0.44, 0.1], PORT.navy, {
          at: [w / 2 - 1.45, WALL / 2 + 0.02, ROOM.d / 2 - 0.01],
          bevel: 0.02,
        });
        written(WORDS.review, {
          at: [w / 2 - 1.45, WALL / 2 + 0.03, ROOM.d / 2 + 0.05],
          glow: 0.9,
          high: 0.42,
          ink: PORT.white,
          most: 2.2,
        });
      });
    },
    d: ROOM.d,
    key: "scale",
    w: room.w,
    x: room.x,
    z: room.z,
  } satisfies Piece<PortKit>;
};
