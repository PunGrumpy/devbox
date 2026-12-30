import type { Vec2, Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/hq/atlas";
import { HOUSE } from "@/world/hq/palette";
import { movedBy } from "@/world/town/kit";
import type { Kit } from "@/world/town/kit";
import { signsWith } from "@/world/town/signs";

const { PI } = Math;
const FACES = { front: 0, left: -PI / 2, right: PI / 2 } as const;

interface Capped {
  readonly cap?: number;
  readonly ink: number;
  readonly over?: number;
  readonly thick?: number;
}

/** What the headquarters is built with: what every town has, and what one finds in an office. */
export const createHouseKit = (kit: Kit, atlas: HouseAtlas) => {
  const { m } = kit;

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
    ...signsWith(kit, atlas, { edge: HOUSE.petrolDark, glass: HOUSE.glass }),
    atlas,
    capped,
    facing: (
      [x, z]: Vec2,
      way: "front" | "left" | "right",
      make: () => void
    ) => {
      m.group({ at: [x, 0, z], turn: [0, FACES[way], 0] }, make);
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
