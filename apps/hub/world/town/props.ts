import { PlaneGeometry } from "three";

import type { Atlas } from "@/world/town/atlas";
import { whitened } from "@/world/town/figures";
import { createMesher } from "@/world/town/mesher";
import type { Cell } from "@/world/town/mesher";

const { PI } = Math;
const WHOLE: Cell = { u0: 0, u1: 1, v0: 0, v1: 1 };

/** The two labels on a piece of work, in front and on top. */
export const labelGeometry = (atlas: Atlas) => {
  const m = createMesher(atlas.white);

  m.sign(0.19, 0.19, WHOLE, { at: [0.03, 0.13, 0.163], glow: 0.2 });
  m.sign(0.19, 0.19, WHOLE, {
    at: [0.03, 0.264, 0.01],
    glow: 0.2,
    turn: [-PI / 2, 0, 0],
  });

  return m.build();
};

/** The face of a sign, with the number on it of those who wait. */
export const countGeometry = (atlas: Atlas) => {
  const m = createMesher(atlas.white);

  m.sign(1, 1, WHOLE, { shine: 0.9 });

  return m.build();
};

/** A slip of paper on a board, and letters painted on the ground: a picture that lies flat. */
export const slipGeometry = (atlas: Atlas) => {
  const m = createMesher(atlas.white);

  m.sign(1, 1, WHOLE, { glow: 0.25, tint: 1 });

  return m.build();
};

/** A disc on the ground, for the dark under what stands there. */
export const blobGeometry = () => {
  const disc = whitened(new PlaneGeometry(2, 2));

  disc.rotateX(-PI / 2);

  return disc;
};
