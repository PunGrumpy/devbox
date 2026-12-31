import type { Vec2, Vec3 } from "@/world/engine/types";
import type { PictureId, WorksAtlas } from "@/world/factory/atlas";
import { WORKS } from "@/world/factory/palette";
import type { Kit } from "@/world/town/kit";
import type { Glow } from "@/world/town/mesher";

const { PI } = Math;
const FACES = { front: 0, left: -PI / 2, right: PI / 2 } as const;

interface Written extends Glow {
  readonly at: Vec3;
  readonly font?: string;
  readonly high: number;
  readonly ink: number;
  readonly isOneLine?: boolean;
  readonly most: number;
  readonly turn?: Vec3;
}

type Toward = "front" | "left" | "right" | "up";

const LOOKS = {
  front: [0, 0, 1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
} as const satisfies Record<Toward, Vec3>;

const facesTo = (
  [a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]]: readonly Vec3[],
  [x, y, z]: Vec3
) => {
  const [one, other] = [
    [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
  ] as const;

  return (
    (one[1] * other[2] - one[2] * other[1]) * x +
      (one[2] * other[0] - one[0] * other[2]) * y +
      (one[0] * other[1] - one[1] * other[0]) * z >
    0
  );
};

interface Edged extends Glow {
  readonly bevel?: number;
  readonly edge?: number;
  readonly ink: number;
  readonly over?: number;
  readonly thick?: number;
}

const movedBy = (kit: Kit, [x, y, z]: Vec3) =>
  ({
    ...kit,
    blot: (at, size, power, up) => {
      kit.blot([at[0] + x, at[1] + z], size, power, (up ?? 0) + y);
    },
    halo: (at, ...look) => {
      kit.halo([at[0] + x, at[1] + y, at[2] + z], ...look);
    },
    lamp: (at, ...look) => {
      kit.lamp([at[0] + x, at[1] + z], ...look);
    },
    letters: (text, at, ...look) => {
      kit.letters(text, [at[0] + x, at[1] + y, at[2] + z], ...look);
    },
    mover: (motion, at, make) => {
      kit.mover(motion, [at[0] + x, at[1] + y, at[2] + z], () => {
        kit.m.group({ at: [-x, -y, -z] }, make);
      });
    },
  }) satisfies Kit;

/** What the factory is built with: what every town has, and what one finds in a workshop. */
export const createWorksKit = (kit: Kit, atlas: WorksAtlas) => {
  const { m } = kit;

  const flat = (
    [wide, high]: Vec2,
    ink: number,
    { at, turn, ...look }: Glow & { readonly at: Vec3; readonly turn?: Vec3 },
    cell?: Parameters<typeof m.sign>[2]
  ) => {
    m.group({ at, turn }, () => {
      m.face(
        [
          [-wide / 2, -high / 2, 0],
          [wide / 2, -high / 2, 0],
          [wide / 2, high / 2, 0],
          [-wide / 2, high / 2, 0],
        ],
        ink,
        { ...look, cell }
      );
    });
  };

  return {
    ...kit,
    atlas,
    flat,
    edged: (
      [w, h, d]: Vec3,
      [x, y, z]: Vec3,
      {
        bevel = 0.03,
        edge = WORKS.greenPale,
        ink,
        over = 0.04,
        thick = 0.1,
        ...lit
      }: Edged
    ) => {
      m.box([w, h - thick, d], ink, {
        at: [x, y + (h - thick) / 2, z],
        ...lit,
      });
      m.box([w + over * 2, thick, d + over * 2], edge, {
        at: [x, y + h - thick / 2, z],
        bevel,
        ...lit,
      });
    },
    slab: (
      corners: readonly Vec3[],
      toward: Toward,
      ink: number,
      look: Glow = {}
    ) => {
      m.face(
        facesTo(corners, LOOKS[toward]) ? corners : corners.toReversed(),
        ink,
        look
      );
    },
    facing: (
      [x, z]: Vec2,
      way: "front" | "left" | "right",
      make: () => void
    ) => {
      m.group({ at: [x, 0, z], turn: [0, FACES[way], 0] }, make);
    },
    picture: (
      id: PictureId,
      size: Vec2,
      look: Glow & {
        readonly at: Vec3;
        readonly ink?: number;
        readonly turn?: Vec3;
      }
    ) => {
      flat(size, look.ink ?? WORKS.white, look, atlas.picture(id));
    },
    written: (
      text: string,
      { at, font, high, ink, isOneLine, most, turn, ...look }: Written
    ) => {
      const print = atlas.letters(text, { font, isOneLine });
      const tall = Math.min(high, most / print.ratio);
      const size = [tall * print.ratio, tall] satisfies Vec2;

      flat(size, ink, { at, clear: 0, turn, ...look }, print);

      return size;
    },
  };
};

export type WorksKit = ReturnType<typeof createWorksKit>;

/** Builds something round its own middle, which stands at `at`. */
export const shifted = (
  kit: WorksKit,
  at: Vec3,
  make: (own: WorksKit) => void
) => {
  kit.m.group({ at }, () => {
    make(createWorksKit(movedBy(kit, at), kit.atlas));
  });
};
