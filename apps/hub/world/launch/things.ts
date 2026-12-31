import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { SAND, THINGS } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import { shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;

const wheel = ({ m }: PortKit, x: number, z: number, r: number) => {
  m.cyl(r, 0.18, PORT.coal, {
    at: [x, r, z],
    sides: 12,
    turn: [PI / 2, 0, 0],
  });
  m.cyl(r * 0.5, 0.2, PORT.steel, {
    at: [x, r, z],
    sides: 8,
    turn: [PI / 2, 0, 0],
  });
};

const tug = (kit: PortKit) => {
  const { halo, m } = kit;

  for (const [x, r] of [
    [0.72, 0.24],
    [1.6, 0.24],
    [-1.5, 0.17],
    [-0.2, 0.17],
  ] as const) {
    wheel(kit, x, 0.46, r);
    wheel(kit, x, -0.46, r);
  }

  m.box([1.44, 0.36, 0.96], PORT.amber, { at: [1.16, 0.42, 0], bevel: 0.07 });
  m.box([0.62, 0.2, 0.84], PORT.amber, { at: [1.5, 0.66, 0], bevel: 0.07 });
  m.box([1.46, 0.09, 0.98], PORT.navy, { at: [1.16, 0.3, 0], bevel: 0.02 });
  m.box([0.42, 0.1, 0.6], PORT.navy, { at: [0.78, 0.65, 0], bevel: 0.03 });
  m.box([0.1, 0.44, 0.6], PORT.navy, { at: [0.54, 0.84, 0], bevel: 0.03 });
  m.bar([1.24, 0.72, 0], [1.08, 1.02, 0], 0.03, PORT.steelDark);
  m.cyl(0.17, 0.035, PORT.coal, {
    at: [1.07, 1.03, 0],
    sides: 12,
    turn: [0, 0, 0.5],
  });
  m.bar([0.52, 0.8, -0.4], [0.52, 1.44, -0.4], 0.03, PORT.steelDark);
  m.ball(0.09, PORT.amber, {
    at: [0.52, 1.5, -0.4],
    rings: 5,
    shine: 1,
    sides: 9,
  });
  halo([0.52, 1.5, -0.4], 1, PORT.amber, 0.6);

  for (const side of [-1, 1]) {
    m.cyl(0.08, 0.04, PORT.lit, {
      at: [1.89, 0.5, side * 0.3],
      shine: 0.8,
      sides: 9,
      turn: [0, 0, PI / 2],
    });
  }

  m.bar([0.3, 0.3, 0], [0.5, 0.3, 0], 0.05, PORT.steelDark);
  m.box([2, 0.12, 1.16], PORT.steel, {
    at: [-0.84, 0.4, 0],
    bevel: 0.02,
    front: PORT.navy,
  });
  m.cyl(0.62, 0.1, PORT.steelDark, { at: [-0.84, 0.5, 0], sides: 18 });
  m.lathe(
    [
      [0.56, 0],
      [0.46, 0.46],
      [0.28, 0.74],
      [0.2, 0.92],
      [0.26, 1.02],
      [0.26, 1.2],
      [0, 1.22],
    ],
    18,
    PORT.steel,
    {
      at: [-0.84, 0.55, 0],
      paint: (up) => (up < 0.4 ? PORT.steelDark : PORT.orange),
    }
  );
};

const castle = ({ m }: PortKit) => {
  const damp = shade(PORT.sandDark, 0.94);

  m.cyl(0.62, 0.12, shade(PORT.sand, 0.96), {
    at: [0, 0.05, 0],
    end: 0.5,
    sides: 14,
  });
  m.cyl(0.24, 0.5, damp, { at: [0, 0.34, 0], end: 0.21, sides: 12 });
  m.cyl(0.21, 0.34, damp, { at: [0, 0.76, 0], end: 0.02, sides: 12 });

  for (const turn of [0.5, 2.6, 4.7]) {
    m.cyl(0.13, 0.3, damp, {
      at: [Math.sin(turn) * 0.32, 0.22, Math.cos(turn) * 0.32],
      end: 0.03,
      sides: 8,
    });
  }

  m.cyl(0.13, 0.26, PORT.orange, {
    at: [0.78, 0.13, 0.18],
    end: 0.17,
    sides: 10,
    top: PORT.sandDark,
  });
  m.bar([0.5, 0.02, 0.42], [0.66, 0.4, 0.5], 0.025, PORT.navy);
};

const telescope = ({ m }: PortKit) => {
  for (const turn of [0.2, 2.3, 4.4]) {
    m.bar(
      [Math.sin(turn) * 0.42, 0, Math.cos(turn) * 0.42],
      [0, 0.94, 0],
      0.04,
      PORT.navy
    );
  }

  m.group({ at: [0, 1.04, 0], turn: [0.8, 1.3, 0] }, () => {
    m.cyl(0.13, 1, PORT.bone, { at: [0, 0.16, 0], end: 0.17, sides: 10 });
    m.cyl(0.19, 0.16, PORT.orange, { at: [0, 0.7, 0], sides: 10 });
    m.cyl(0.07, 0.3, PORT.navy, { at: [0, -0.46, 0], sides: 8 });
  });
};

const box = ({ m }: PortKit) => {
  m.box([0.62, 0.34, 0.42], PORT.seaDark, { at: [0, 0.17, 0], bevel: 0.03 });
  m.box([0.66, 0.1, 0.46], PORT.white, { at: [0, 0.39, 0], bevel: 0.02 });
  m.bar([-0.26, 0.46, 0], [0.26, 0.46, 0], 0.03, PORT.steelDark);
};

const BUILDS = {
  box: { build: box, y: SAND.y },
  castle: { build: castle, y: SAND.y },
  telescope: { build: telescope, y: SAND.y },
  tug: { build: tug, y: 0 },
} as const;

/** What lies about on this launch site. */
export const thingPieces = ({ site: { things } }: Yard) =>
  things.map(({ id, x, z }) => {
    const { build, y } = BUILDS[id];
    const { d, w } = THINGS[id];

    return {
      d,
      w,
      build: (kit) => {
        kit.blot([x, z], [w + 0.4, d + 0.4], 0.4, y);
        shifted(kit, [x, y, z], build);
      },
      key: `thing:${id}`,
      x: x - w / 2,
      z: z - d / 2,
    } satisfies Piece<PortKit>;
  });
