import type { Vec2 } from "@/world/engine/types";
import { SLAB, STOREYS, STREET } from "@/world/hq/house";
import type { House } from "@/world/hq/house";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const HIGH = STOREYS.first - SLAB;
const LEAST = 0.7;
const SET = 1.75;
const WARM = 0xff_cc_84;

const sofa = ({ m }: HouseKit, x: number, z: number) => {
  m.box([1.16, 0.24, 0.5], HOUSE.teal, { at: [x, 0.24, z], bevel: 0.05 });
  m.box([1.16, 0.42, 0.16], HOUSE.teal, {
    at: [x, 0.5, z - 0.22],
    bevel: 0.05,
  });
  m.box([0.34, 0.3, 0.1], HOUSE.yellow, {
    at: [x - 0.32, 0.5, z - 0.1],
    bevel: 0.04,
    turn: [-0.2, 0, 0.12],
  });

  for (const side of [-1, 1]) {
    m.box([0.14, 0.36, 0.5], HOUSE.teal, {
      at: [x + side * 0.58, 0.32, z],
      bevel: 0.05,
    });
  }
};

const machine = ({ halo, lamp, m }: HouseKit, x: number, z: number) => {
  m.box([0.78, 1.5, 0.5], HOUSE.sky, { at: [x, 0.78, z], bevel: 0.03 });
  m.box([0.54, 1.06, 0.03], 0xe6_f6_ff, {
    at: [x - 0.07, 0.92, z + 0.25],
    shine: 0.55,
  });

  for (let shelf = 0; shelf < 4; shelf += 1) {
    for (let can = 0; can < 4; can += 1) {
      const inks = [HOUSE.marigold, HOUSE.leaf, HOUSE.coffee, HOUSE.teal];

      m.box([0.07, 0.15, 0.04], inks[(shelf + can * 2) % 4] ?? HOUSE.teal, {
        at: [x - 0.26 + can * 0.125, 0.52 + shelf * 0.25, z + 0.27],
        glow: 0.5,
      });
    }
  }

  halo([x, 0.95, z + 0.4], 1.6, 0xa8_dc_ff, 0.25);
  lamp([x, z + 0.8], 1.3, 0xb4_dc_ff, 0.45);
};

const shelves = ({ m }: HouseKit, x: number, z: number) => {
  m.box([1.1, 1.5, 0.3], HOUSE.oak, { at: [x, 0.76, z - 0.12] });

  for (let shelf = 0; shelf < 4; shelf += 1) {
    m.box([0.98, 0.27, 0.02], HOUSE.oakDark, {
      at: [x, 0.29 + shelf * 0.35, z + 0.035],
    });

    for (let book = 0; book < 5; book += 1) {
      const inks = [HOUSE.sky, HOUSE.cream, HOUSE.teal, HOUSE.yellow];

      if ((shelf * 3 + book) % 4 !== 0) {
        m.box([0.12, 0.2, 0.06], inks[(shelf + book) % 4] ?? HOUSE.cream, {
          at: [x - 0.36 + book * 0.17, 0.27 + shelf * 0.35, z + 0.05],
        });
      }
    }
  }
};

const SETS = [sofa, machine, shelves] as const;

const bayPiece = ([from, until]: Vec2, front: number, at: number) => {
  const w = until - from;
  const middle = (from + until) / 2;
  const back = front - STREET.deep + 0.06;
  const glass = front - 0.28;

  return {
    w,
    build: (kit) => {
      const { lamp, m, pane, pendant, plant } = kit;
      const count = Math.floor(w / SET);
      const frames = Math.max(1, Math.round(w / 1.25));

      m.box([w, HIGH, 0.06], both(0xf6_e2_ba, 0xff_cc_80), {
        at: [middle, HIGH / 2, back],
        glow: 0.5,
      });
      m.box([w, 0.04, STREET.deep - 0.3], HOUSE.oakPale, {
        at: [middle, 0.02, (back + glass) / 2],
      });

      for (let index = 0; index < count; index += 1) {
        const x = from + ((index + 0.5) * w) / count;

        SETS[(index + at) % SETS.length]?.(kit, x, back + 0.5);
        pendant([x + 0.3, 1.62, back + 1], HIGH, 0, {
          power: 0.7,
          radius: 1.9,
        });
      }

      if (count === 0) {
        plant([middle, 0.04, back + 0.8], 1.2);
        lamp([middle, back + 0.9], 1.6, WARM, 0.8);
      }

      for (let index = 0; index < frames; index += 1) {
        pane(
          [w / frames, HIGH - 0.2],
          [from + ((index + 0.5) * w) / frames, HIGH / 2, glass]
        );
      }

      for (let index = 0; index <= frames; index += 1) {
        m.box([0.06, HIGH, 0.08], HOUSE.wall, {
          at: [from + (index * w) / frames, HIGH / 2, glass],
        });
      }

      m.box([w, 0.16, 0.12], HOUSE.wall, { at: [middle, 0.08, glass] });
      m.box([w, 0.05, 0.08], HOUSE.wall, { at: [middle, 1.72, glass] });
      lamp([middle, front + 0.5], Math.max(1.5, w * 0.6), WARM, 0.55);
    },
    d: 1,
    key: `lobby:${at}`,
    x: from,
    z: front - 1,
  } satisfies Piece<HouseKit>;
};

/** What is behind the glass between the rooms at the street: where a visitor would wait. */
export const lobbyPieces = ({ board, d, entrance, inner, scale }: House) => {
  const start = board === null ? inner.x + 0.08 : board.x + board.w / 2 + 0.16;

  const gaps = [
    [start, entrance.x - entrance.w / 2 - 0.04],
    [entrance.x + entrance.w / 2 + 0.04, scale.x - scale.w / 2 - 0.12],
  ] satisfies readonly Vec2[];

  return gaps.flatMap((gap, at) =>
    gap[1] - gap[0] > LEAST ? [bayPiece(gap, d, at)] : []
  );
};
