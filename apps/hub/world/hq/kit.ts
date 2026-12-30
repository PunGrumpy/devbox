import type { Vec2, Vec3 } from "@/world/engine/types";
import type { HouseAtlas, PictureId } from "@/world/hq/atlas";
import { HOUSE } from "@/world/hq/palette";
import { shade } from "@/world/town/ink";
import type { Kit } from "@/world/town/kit";
import type { Glow } from "@/world/town/mesher";

const { PI } = Math;
const FACES = { front: 0, left: -PI / 2, right: PI / 2 } as const;
const CLEAR = 0.84;

const LEAF = 0.014;

interface Written extends Glow {
  readonly at: Vec3;
  readonly deep?: number;
  readonly high: number;
  readonly ink: number;
  readonly isOneLine?: boolean;
  readonly most: number;
  readonly turn?: Vec3;
}

interface Capped {
  readonly cap?: number;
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

/** What the headquarters is built with: what every town has, and what one finds in an office. */
export const createHouseKit = (kit: Kit, atlas: HouseAtlas) => {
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

  const pane = (size: Vec2, at: Vec3, turn: Vec3 = [0, 0, 0]) => {
    flat(size, HOUSE.glass, { at, turn, clear: CLEAR, glow: 0.12 });
  };

  const capped = (
    [w, h, d]: Vec3,
    [x, y, z]: Vec3,
    { cap = HOUSE.oakPale, ink, over = 0.05, thick = 0.1 }: Capped
  ) => {
    m.box([w, h - thick, d], ink, { at: [x, y + (h - thick) / 2, z] });
    m.box([w + over * 2, thick, d + over * 2], cap, {
      at: [x, y + h - thick / 2, z],
      bevel: 0.03,
    });
  };

  return {
    ...kit,
    atlas,
    capped,
    flat,
    pane,
    picture: (
      id: PictureId,
      size: Vec2,
      look: Glow & {
        readonly at: Vec3;
        readonly ink?: number;
        readonly turn?: Vec3;
      }
    ) => {
      flat(size, look.ink ?? 0xff_ff_ff, look, atlas.picture(id));
    },
    facing: (
      [x, z]: Vec2,
      way: "front" | "left" | "right",
      make: () => void
    ) => {
      m.group({ at: [x, 0, z], turn: [0, FACES[way], 0] }, make);
    },
    written: (
      text: string,
      {
        at,
        deep = 0,
        high,
        ink,
        isOneLine,
        most,
        turn = [0, 0, 0],
        ...look
      }: Written
    ) => {
      const print = atlas.letters(text, isOneLine);
      const tall = Math.min(high, most / print.ratio);
      const size = [tall * print.ratio, tall] satisfies Vec2;

      m.group({ at, turn }, () => {
        const fat = deep > 0 ? atlas.letters(text, isOneLine, 7) : print;
        const steps = Math.ceil(deep / LEAF);

        for (let step = steps; step > 0; step -= 1) {
          flat(
            size,
            step === 1 ? HOUSE.petrolDark : shade(HOUSE.petrolDark, 1.5),
            { at: [0, 0, -LEAF * step], clear: 0 },
            fat
          );
        }

        flat(size, ink, { at: [0, 0, 0], clear: 0, ...look }, print);
      });

      return size[0];
    },
  };
};

export type HouseKit = ReturnType<typeof createHouseKit>;

/** Builds something round its own middle, which stands at `at`. */
export const shifted = (
  kit: HouseKit,
  at: Vec3,
  make: (own: HouseKit) => void
) => {
  kit.m.group({ at }, () => {
    make(createHouseKit(movedBy(kit, at), kit.atlas));
  });
};
