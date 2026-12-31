import type { Vec2 } from "@/world/engine/types";
import type { PortKit } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { restsFor, SAND } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import type { Piece } from "@/world/town/kit";

const chair = ({ m }: PortKit, ink: number) => {
  for (const side of [-1, 1]) {
    m.bar(
      [side * 0.36, 0, 0.34],
      [side * 0.36, 0.36, -0.36],
      0.035,
      PORT.steel
    );
    m.bar([side * 0.36, 0, -0.4], [side * 0.36, 0.36, 0.3], 0.035, PORT.steel);
    m.bar(
      [side * 0.36, 0.3, -0.24],
      [side * 0.36, 1.02, -0.52],
      0.035,
      PORT.steel
    );
  }

  m.box([0.7, 0.05, 0.62], ink, { at: [0, 0.32, 0.02] });
  m.box([0.7, 0.66, 0.05], ink, { at: [0, 0.68, -0.4], turn: [-0.36, 0, 0] });
  m.box([0.16, 0.06, 0.63], PORT.bone, { at: [0, 0.325, 0.02] });
  m.box([0.16, 0.67, 0.06], PORT.bone, {
    at: [0, 0.68, -0.4],
    turn: [-0.36, 0, 0],
  });
};

const box = ({ m }: PortKit) => {
  m.box([0.62, 0.34, 0.42], PORT.seaDark, { at: [0, 0.17, 0], bevel: 0.03 });
  m.box([0.66, 0.1, 0.46], PORT.white, { at: [0, 0.39, 0], bevel: 0.02 });
  m.bar([-0.26, 0.46, 0], [0.26, 0.46, 0], 0.03, PORT.steelDark);
};

const standing = (
  kit: PortKit,
  [x, z]: Vec2,
  turn: number,
  make: (kit: PortKit) => void
) => {
  kit.blot([x, z], [1, 0.9], 0.3, SAND.y);
  kit.m.group({ at: [x, SAND.y, z], turn: [0, turn, 0] }, () => {
    make(kit);
  });
};

/** Where people rest: two folding chairs on the sand for each machine, and a cool box by the first of them. */
export const restPieces = ({ seats, site }: Yard) => {
  const names = seats.size === 0 ? ["nobody"] : [...seats.keys()];

  return names.map((name, pair) => {
    const [one, other] = restsFor(site, pair);

    return {
      build: (kit) => {
        for (const [{ x, yaw, z }, ink] of [
          [one, PORT.seaDark],
          [other, PORT.sea],
        ] as const) {
          standing(kit, [x, z], yaw, (own) => {
            chair(own, ink);
          });
        }

        if (pair === 0) {
          standing(kit, [(one.x + other.x) / 2 + 0.1, one.z + 0.86], 0.3, box);
        }
      },
      d: SAND.d,
      key: `rest:${name}`,
      w: SAND.pair,
      x: (one.x + other.x - SAND.pair) / 2,
      z: one.z - SAND.d / 2,
    } satisfies Piece<PortKit>;
  });
};
