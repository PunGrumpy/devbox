import type { Vec2 } from "@/world/engine/types";
import { BACK, SLAB, STOREYS, STREET } from "@/world/hq/house";
import type { House } from "@/world/hq/house";
import type { HouseKit } from "@/world/hq/kit";
import { reads, rides } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { buildPet } from "@/world/hq/pets";
import type { PetId } from "@/world/hq/pets";
import { liftFrom, TIERS } from "@/world/hq/plan";
import { alongOf, longOf, tubeOf } from "@/world/hq/tube";
import { WORDS } from "@/world/hq/words";
import { under } from "@/world/town/blocks";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import type { Patch, Rack } from "@/world/town/plan";

const { PI } = Math;
const WARM = 0xff_cc_84;

const room = (
  { m }: HouseKit,
  [from, until]: Vec2,
  front: number,
  { floor, wall }: { readonly floor: number; readonly wall: number }
) => {
  const w = until - from;
  const middle = (from + until) / 2;
  const back = front - STREET.deep;

  m.box([w, 0.05, STREET.deep - 0.1], floor, {
    at: [middle, 0.025, front - STREET.deep / 2 - 0.05],
    glow: 0.16,
  });
  m.box([w, STREET.high, 0.06], wall, {
    at: [middle, STREET.high / 2, back + 0.04],
    glow: 0.42,
  });
};

const overDoor = (
  { m, written }: HouseKit,
  text: string,
  x: number,
  front: number,
  wide: number
) => {
  m.box([wide, STREET.beam - 0.02, 0.06], both(0x2a_5c_a8, 0x24_36_80), {
    at: [x, STREET.high + STREET.beam / 2, front - 0.02],
    bevel: 0.015,
    glow: 0.2,
  });
  written(text, {
    at: [x, STREET.high + STREET.beam / 2 - 0.01, front + 0.02],
    glow: 0.95,
    high: 0.46,
    ink: 0xff_f4_da,
    isOneLine: true,
    most: wide - 0.2,
  });
};

const postRoom = (kit: HouseKit, rack: Rack, front: number) => {
  const { lamp, m } = kit;
  const { w, x, z } = rack;
  const [from, until] = [x - w / 2 - 0.2, x + w / 2 + 0.1];

  room(kit, [from, until], front, {
    floor: HOUSE.oakPale,
    wall: 0xf4_dc_ac,
  });
  overDoor(kit, WORDS.board, x, front, Math.min(w, 2.5));

  for (const [y, off] of TIERS.board) {
    m.box([w, 0.05, 0.5], HOUSE.oakPale, {
      at: [x, y - 0.03, z + off],
      bevel: 0.012,
    });
    m.box([w, y - 0.05, 0.42], y > 0.7 ? HOUSE.oak : HOUSE.oakDark, {
      at: [x, (y - 0.05) / 2, z + off - 0.01],
    });
  }

  for (let column = 0; column <= rack.columns; column += 1) {
    m.box([0.03, 0.42, 0.4], HOUSE.oakPale, {
      at: [x - w / 2 + (column * w) / rack.columns, 1.2, z - 0.24],
    });
  }

  for (let column = 0; column < rack.columns * 2; column += 1) {
    const step = w / (rack.columns * 2);
    const at = x - w / 2 + (column + 0.5) * step;

    m.box([step - 0.05, 0.3, 0.04], HOUSE.oakDark, {
      at: [at, 1.68, front - STREET.deep + 0.1],
      glow: 0.2,
    });

    if (column % 3 !== 1) {
      m.box(
        [step - 0.16, 0.18, 0.05],
        column % 2 === 0 ? HOUSE.paper : HOUSE.sky,
        {
          at: [at, 1.63, front - STREET.deep + 0.12],
          glow: 0.35,
          turn: [0, 0, 0.06],
        }
      );
    }
  }

  lamp([x, front - 0.6], 1.9, WARM, 0.95);
  lamp([x, front + 0.5], 1.7, WARM, 0.5);
};

const reviewRoom = (
  kit: HouseKit,
  { shelves }: House,
  { from, front }: { readonly from: number; readonly front: number }
) => {
  const { halo, lamp, m, pane } = kit;
  const { w, x, z } = shelves;
  const until = x + w / 2 + 0.25;
  const middle = (from + until) / 2;

  room(kit, [from, until], front, {
    floor: 0x9c_a0_a8,
    wall: 0xcf_e6_f4,
  });
  overDoor(kit, WORDS.review, middle, front, 2.7);

  const wide = until - from - 0.2;

  m.box([wide, 0.07, 0.98], HOUSE.paper, {
    at: [middle, 0.72, z],
    bevel: 0.02,
    glow: 0.5,
  });
  m.box([wide - 0.16, 0.02, 0.82], both(0xff_f8_e8, 0xff_ee_c8), {
    at: [middle, 0.755, z],
    glow: 1,
  });

  for (const side of [-1, 1]) {
    m.box([0.08, 0.7, 0.8], HOUSE.oak, {
      at: [middle + side * (wide / 2 - 0.2), 0.35, z],
    });
  }

  for (let at = from + 0.7; at < until - 0.4; at += 1.3) {
    m.box([0.9, 0.05, 0.1], HOUSE.lit, {
      at: [at, STREET.high - 0.12, z + 0.05],
      shine: 0.7,
    });
    lamp([at, z + 0.3], 1.6, 0xff_dc_a8, 0.6);
    halo([at, 0.8, z + 0.1], 1.8, 0xff_e4_b0, 0.16);
  }

  for (const at of [from, until]) {
    pane(
      [STREET.deep, STREET.high],
      [at, STREET.high / 2, front - STREET.deep / 2],
      [0, PI / 2, 0]
    );
    m.box([0.05, STREET.high, 0.05], HOUSE.steel, {
      at: [at, STREET.high / 2, front - 0.06],
    });
  }

  for (const part of [0.13, 0.87]) {
    pane(
      [wide * 0.25, STREET.high],
      [from + (until - from) * part, STREET.high / 2, front - 0.08]
    );
  }

  lamp([middle, front + 0.6], 2.2, 0xff_dc_a8, 0.4);
};

const glassOf = ({ m, mover }: HouseKit, { x, z }: Patch) => {
  m.cyl(0.09, 0.05, HOUSE.brass, { at: [x + 0.3, 0.79, z - 0.32], sides: 10 });
  m.bar(
    [x + 0.3, 0.8, z - 0.32],
    [x + 0.3, 1.34, z - 0.32],
    0.028,
    HOUSE.brass
  );
  mover(reads, [x + 0.3, 1.34, z - 0.32], () => {
    m.bar([0, 0, 0], [-0.3, -0.06, 0.36], 0.024, HOUSE.brass);
    m.group({ at: [-0.3, -0.08, 0.38], turn: [0.3, 0, 0] }, () => {
      m.cyl(0.25, 0.05, HOUSE.brass, { isOpen: true, sides: 14 });
      m.cyl(0.22, 0.056, 0xe8_f6_ff, { sides: 14, glow: 0.7 });
    });
  });
};

const entranceOf = (
  kit: HouseKit,
  { entrance: { w, x } }: House,
  front: number
) => {
  const { atlas, flat, lamp, m, pane, plant } = kit;
  const back = front - 0.9;

  m.box([w, STREET.high, 0.06], 0xff_d8_90, {
    at: [x, STREET.high / 2, back - 0.5],
    glow: 0.7,
  });
  m.box([w, 0.05, 1.4], HOUSE.cream, { at: [x, 0.025, front - 0.7] });

  for (const side of [-1, 1]) {
    pane(
      [w / 2 - 0.16, STREET.high - 0.2],
      [x + (side * w) / 4, STREET.high / 2 - 0.1, back]
    );
    m.box([0.05, STREET.high, 0.07], HOUSE.steel, {
      at: [x + side * (w / 2 - 0.06), STREET.high / 2, back],
    });
    m.box([0.03, 0.4, 0.05], HOUSE.brass, {
      at: [x + side * 0.09, 0.95, back + 0.05],
    });
    plant([x + side * (w / 2 - 0.12), 0, front + 0.02], 0.82, {
      kind: 1,
      seed: side,
    });
  }

  m.box([0.04, STREET.high, 0.06], HOUSE.steel, {
    at: [x, STREET.high / 2, back],
  });
  m.box([1.2, 0.02, 0.6], HOUSE.teal, { at: [x, 0.04, front - 0.1] });
  flat(
    [0.2, 0.2],
    0xff_ff_ff,
    { at: [x, 1.7, back + 0.02] },
    atlas.label("HQ")
  );
  lamp([x, front + 0.2], 2, WARM, 0.8);
};

const liftOf = (kit: HouseKit, house: House, pet: PetId) => {
  const { halo, lamp, m, mover, pane, picture } = kit;
  const { lift, tall } = house;
  const { d, w, x, z } = lift;
  const top = tall + 0.62;
  const { low, top: high } = liftFrom(house);

  for (const [side, deep] of [
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const) {
    m.box([0.08, top, 0.08], HOUSE.wall, {
      at: [x + (side * w) / 2, top / 2, z + (deep * d) / 2],
    });
  }

  m.box([0.08, top, d], both(0xe4_ee_f4, 0x3a_4a_94), {
    at: [x - w / 2, top / 2, z],
    glow: 0.1,
  });
  m.box([w, top, 0.06], both(0xda_e8_f0, 0x34_44_8c), {
    at: [x, top / 2, z - d / 2],
    glow: 0.1,
  });

  for (let y = STOREYS.first; y < tall + 0.1; y += STOREYS.rise) {
    m.box([w + 0.08, 0.1, 0.08], HOUSE.wall, {
      at: [x, y - SLAB / 2, z + d / 2],
    });
    m.box([0.08, 0.1, d], HOUSE.wall, { at: [x + w / 2, y - SLAB / 2, z] });
  }

  for (let from = 0; from < top - 0.2; from += STOREYS.rise) {
    const long = Math.min(STOREYS.rise, top - from);

    pane([w - 0.08, long - 0.06], [x, from + long / 2, z + d / 2]);
    pane(
      [d - 0.08, long - 0.06],
      [x + w / 2, from + long / 2, z],
      [0, PI / 2, 0]
    );
  }

  m.box([w + 0.24, 0.14, d + 0.24], HOUSE.wall, {
    at: [x, top + 0.07, z],
    bevel: 0.04,
  });
  m.box([w * 0.6, 0.34, d * 0.6], HOUSE.shade, {
    at: [x, top + 0.3, z],
    bevel: 0.03,
  });
  m.bar([x + 0.2, top + 0.4, z], [x + 0.2, top + 1.3, z], 0.018, HOUSE.steel);

  mover(rides(high - low), [x, high, z], () => {
    const wide = w - 0.26;

    m.box([wide, 0.08, d - 0.26], HOUSE.oakPale, { at: [0, 0.02, 0] });
    m.box([wide, 0.08, d - 0.26], HOUSE.steel, { at: [0, 1.72, 0] });
    m.box([wide * 0.8, 0.03, d * 0.6], HOUSE.lit, {
      at: [0, 1.67, 0],
      shine: 0.9,
    });
    m.box([wide, 1.66, 0.05], 0xff_dc_9c, {
      at: [0, 0.88, -d / 2 + 0.16],
      glow: 0.75,
    });
    m.bar([0, 1.74, 0], [0, 3.6, 0], 0.015, HOUSE.steel, { sides: 3 });

    if (pet !== "none") {
      m.box([wide * 0.72, 0.07, d * 0.5], HOUSE.teal, {
        at: [0, 0.09, 0.04],
        bevel: 0.03,
      });
    }

    if (pet !== "none") {
      buildPet[pet](kit, [0, 0.13, 0.06]);
    }
  });

  for (const { y } of house.storeys) {
    const from = house.inner.x + house.inner.w;
    const until = x - w / 2;

    m.box([until - from + 0.1, 0.14, 0.86], HOUSE.wall, {
      at: [(from + until) / 2, y - 0.07, z + 0.1],
      bevel: 0.03,
    });
    kit.railing([from + 0.05, z + 0.5], [until, z + 0.5], y);
  }

  picture("lift", [0.86, 0.3], { at: [x, 1.35, z + d / 2 + 0.03], glow: 0.35 });
  lamp([x, z + 0.8], 1.2, WARM, 0.35, high);

  for (const { y } of house.storeys) {
    m.box([w * 0.5, 0.03, 0.05], HOUSE.lit, {
      at: [x, y - 0.32, z - d / 2 + 0.06],
      shine: 0.7,
    });
    halo([x, y - 0.3, z], 1.7, WARM, 0.3);
  }
};

const TUBE = 0.27;

const tubePiece = (house: House) => {
  const { bay, storeys } = house;
  const way = tubeOf(house);

  return {
    build: ({ m }) => {
      for (const [index, to] of way.entries()) {
        const from = way[index - 1];

        if (from !== undefined) {
          m.bar(from, to, TUBE, HOUSE.tube, {
            clear: 0.7,
            glow: 0.7,
            sides: 12,
          });
        }
      }

      const rings = Math.round(longOf(way) / 1.25);

      for (let ring = 1; ring < rings; ring += 1) {
        m.bar(
          alongOf(way, ring / rings - 0.006),
          alongOf(way, ring / rings + 0.006),
          TUBE + 0.035,
          HOUSE.brass,
          { sides: 10 }
        );
      }

      m.cyl(TUBE + 0.08, 0.14, HOUSE.brass, {
        at: way.at(-1),
        isOpen: true,
        sides: 12,
        turn: [0.9, 0, 0],
      });
    },
    d: bay.z - BACK,
    key: `tube:${storeys.length}:${longOf(way).toFixed(1)}`,
    w: 1,
    x: bay.x - 0.5,
    z: BACK,
  } satisfies Piece<HouseKit>;
};

const stationOf = (kit: HouseKit, { x, z }: Patch) => {
  const { blot, halo, lamp, m, written } = kit;

  blot([x, z], [1.3, 1.1], 0.6);
  m.box([0.98, 0.5, 0.82], HOUSE.wall, { at: [x, 0.25, z], bevel: 0.06 });
  m.box([0.78, 0.06, 0.62], HOUSE.teal, {
    at: [x, 0.52, z + 0.02],
    bevel: 0.02,
    glow: 0.3,
  });
  m.cyl(TUBE + 0.07, 0.16, HOUSE.brass, {
    at: [x, 0.92, z - 0.12],
    sides: 14,
    turn: [-0.3, 0, 0],
  });
  halo([x, 0.8, z + 0.1], 2, 0x8c_e8_d8, 0.35);
  lamp([x - 0.2, z + 0.3], 2.1, 0xb8_f0_dc, 0.6);
  m.box([1.14, 0.96, 0.05], HOUSE.cream, {
    at: [x, 1.42, z - 0.5],
    bevel: 0.02,
    glow: 0.25,
  });

  for (const side of [-1, 1]) {
    m.box([0.05, 1.5, 0.05], HOUSE.slate, {
      at: [x + side * 0.5, 0.75, z - 0.54],
    });
  }

  written(WORDS.merged, {
    at: [x, 2.06, z - 0.5],
    glow: 0.95,
    high: 0.42,
    ink: both(0x1f_80_60, 0x9c_f4_cc),
    most: 1,
  });
};

const shrineOf = ({ blot, halo, m }: HouseKit, [x, z]: Vec2) => {
  blot([x, z], [0.8, 0.8], 0.5);
  m.box([0.56, 0.08, 0.56], HOUSE.paper, { at: [x, 0.04, z], bevel: 0.02 });
  m.cyl(0.1, 0.86, HOUSE.paper, { at: [x, 0.5, z], end: 0.08, sides: 8 });
  m.box([0.52, 0.05, 0.5], HOUSE.brass, { at: [x, 0.95, z], bevel: 0.015 });
  m.box([0.3, 0.24, 0.26], HOUSE.paper, { at: [x, 1.09, z - 0.02] });
  m.box([0.14, 0.17, 0.02], HOUSE.brass, {
    at: [x, 1.06, z + 0.115],
    glow: 0.6,
  });

  for (const [wide, y] of [
    [0.5, 1.22],
    [0.34, 1.34],
    [0.2, 1.46],
  ] as const) {
    m.lathe(
      [
        [wide * 0.72, 0],
        [wide * 0.28, 0.14],
      ],
      4,
      HOUSE.marigold,
      { at: [x, y, z - 0.02], glow: 0.2, isFlat: true, turn: [0, PI / 4, 0] }
    );
  }

  m.cyl(0.03, 0.3, HOUSE.brass, {
    at: [x, 1.7, z - 0.02],
    end: 0.004,
    sides: 6,
  });

  for (let index = 0; index < 9; index += 1) {
    const angle = (index / 9) * PI * 2;

    m.ball(0.045, HOUSE.marigold, {
      at: [
        x + Math.sin(angle) * 0.14,
        0.82 - Math.cos(angle) * 0.03,
        z + Math.cos(angle) * 0.14,
      ],
      isFlat: true,
      rings: 3,
      sides: 5,
    });
  }

  halo([x, 1.1, z + 0.2], 1, WARM, 0.3);
};

const scooterOf = ({ blot, m }: HouseKit, [x, z]: Vec2) => {
  blot([x, z], [1.1, 0.5], 0.5);
  m.group({ at: [x, 0, z], turn: [0, 0.5, 0] }, () => {
    for (const at of [-0.36, 0.38]) {
      m.cyl(0.17, 0.09, HOUSE.coal, {
        at: [at, 0.17, 0],
        sides: 12,
        turn: [PI / 2, 0, 0],
      });
      m.cyl(0.08, 0.1, HOUSE.steel, {
        at: [at, 0.17, 0],
        sides: 8,
        turn: [PI / 2, 0, 0],
      });
    }

    m.box([0.46, 0.2, 0.2], HOUSE.teal, { at: [-0.24, 0.36, 0], bevel: 0.05 });
    m.box([0.46, 0.08, 0.2], HOUSE.coal, { at: [-0.22, 0.49, 0], bevel: 0.03 });
    m.box([0.3, 0.05, 0.2], HOUSE.teal, { at: [0.1, 0.2, 0] });
    m.box([0.09, 0.46, 0.22], HOUSE.teal, {
      at: [0.28, 0.42, 0],
      bevel: 0.03,
      turn: [0, 0, 0.3],
    });
    m.bar([0.24, 0.66, -0.2], [0.24, 0.66, 0.2], 0.02, HOUSE.coal);
    m.ball(0.05, HOUSE.lit, {
      at: [0.36, 0.58, 0],
      glow: 0.9,
      rings: 3,
      sides: 6,
    });
    m.box([0.24, 0.22, 0.26], HOUSE.leaf, {
      at: [-0.44, 0.65, 0],
      bevel: 0.03,
    });
  });
};

/** All that stands at the street: the rooms under the house and what is before it. */
export const streetPieces = (house: House, pet: PetId) => {
  const { bay, board, d, entrance, scale, storeys, w } = house;

  return [
    ...(board === null
      ? []
      : [
          {
            ...under("board", board),
            build: (kit) => {
              postRoom(kit, board, d);
            },
          } satisfies Piece<HouseKit>,
        ]),
    {
      ...under("entrance", entrance),
      build: (kit) => {
        entranceOf(kit, house, d);
      },
    },
    {
      ...under("shelves", house.shelves),
      build: (kit) => {
        reviewRoom(kit, house, {
          from: scale.x - scale.w / 2 - 0.05,
          front: d,
        });
      },
    },
    {
      ...under("scale", scale),
      build: (kit) => {
        glassOf(kit, scale);
      },
    },
    {
      ...under(`lift:${pet}:${storeys.length}`, house.lift),
      build: (kit) => {
        liftOf(kit, house, pet);
      },
    },
    {
      ...under("bay", bay),
      build: (kit) => {
        stationOf(kit, bay);
      },
    },
    tubePiece(house),
    {
      build: (kit) => {
        shrineOf(kit, [0.62, d + 1.95]);
        scooterOf(kit, [2.2, d + 2]);
        kit.letters(
          WORDS.parking,
          [2.2, 0.014, d + 2.36],
          0.3,
          both(0xff_ff_ff, 0xd8_e0_ff)
        );
      },
      d: 1,
      key: "corner",
      w: 1,
      x: 0,
      z: d + 1,
    },
    {
      build: ({ m, plant }) => {
        const x = w - 0.75;
        const z = d + 1.98;

        m.box([0.9, 0.26, 0.6], HOUSE.pot, { at: [x, 0.13, z], bevel: 0.04 });
        plant([x - 0.18, 0.1, z], 0.86, { kind: 2 });
        plant([x + 0.24, 0.1, z], 0.6, { kind: 0, seed: 4 });
        m.box([1.3, 0.06, 0.4], HOUSE.oak, {
          at: [x - 1.5, 0.3, z],
          bevel: 0.015,
        });

        for (const side of [-1, 1]) {
          m.box([0.08, 0.3, 0.34], shade(HOUSE.slate, 1), {
            at: [x - 1.5 + side * 0.5, 0.14, z],
          });
        }
      },
      d: 1,
      key: "bench",
      w: 1,
      x: w - 1,
      z: d + 1,
    },
  ] satisfies readonly Piece<HouseKit>[];
};

/** The one desk of a house that nobody is in yet. */
export const firstPiece = ({ inner, storeys }: House) => {
  const [storey] = storeys;
  const { d = 4, y = 0, z = 0 } = storey ?? {};

  return {
    d,
    y,
    z,
    build: (kit) => {
      const { chair, m, pendant, picture, plant } = kit;
      const middle = inner.x + inner.w / 2;
      const desk = z + 2;

      m.box([inner.w - 0.2, 0.03, d - 0.2], HOUSE.oak, {
        at: [middle, y + 0.012, z + d / 2 - 0.1],
      });
      m.box([inner.w, STOREYS.rise - SLAB, 0.1], 0xc6_e0_f6, {
        at: [middle, y + (STOREYS.rise - SLAB) / 2, z],
        glow: 0.3,
      });

      const count = Math.floor(inner.w / 1.6);

      for (let index = 0; index < count; index += 1) {
        const at = inner.x + ((index + 0.5) * inner.w) / count;

        m.box([1.24, 1.2, 0.05], HOUSE.paper, {
          at: [at, y + 1.12, z + 0.06],
          bevel: 0.015,
        });
        picture("city", [1.12, 1.08], {
          at: [at, y + 1.12, z + 0.09],
          glow: 0.7,
          ink: HOUSE.night,
        });
      }

      m.box([1.5, 0.06, 0.7], HOUSE.paper, {
        at: [middle, y + 0.46, desk],
        bevel: 0.02,
      });

      for (const side of [-1, 1]) {
        m.box([0.05, 0.46, 0.56], HOUSE.oak, {
          at: [middle + side * 0.66, y + 0.23, desk],
        });
        pendant(
          [middle + side * inner.w * 0.32, y + 1.68, z + 1.2],
          y + STOREYS.rise - SLAB,
          y
        );
      }

      pendant([middle, y + 1.62, z + 1.3], y + STOREYS.rise - SLAB, y, {
        power: 1,
        radius: 3,
      });
      chair([middle, y, desk - 0.74], HOUSE.sky);
      m.box([0.4, 0.02, 0.28], HOUSE.steel, {
        at: [middle, y + 0.5, desk + 0.02],
      });
      plant([inner.x + 0.7, y, z + d - 0.6], 1.1);
      plant([inner.x + inner.w - 0.7, y, z + d - 0.7], 0.9, { kind: 1 });
    },
    key: "first",
    w: inner.w,
    x: inner.x,
  } satisfies Piece<HouseKit>;
};
