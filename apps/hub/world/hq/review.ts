import { ROOM, TABLE, tableIn } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const COOL = 0xc8_f6_f0;
const LOW = 0.86;
const POST = 0.18;
const DOOR = 1.4;
const { PI } = Math;

const railed = (
  { m, pane }: HouseKit,
  long: number,
  { bays, isOpen = false }: { bays: number; isOpen?: boolean }
) => {
  const wide = (long - POST) / bays;

  for (let post = 0; post <= bays; post += 1) {
    m.box([POST, LOW, POST], HOUSE.petrolDark, {
      at: [post * wide + POST / 2, LOW / 2, 0],
    });

    if (post < bays) {
      pane(
        [wide - POST, LOW - 0.1],
        [POST / 2 + (post + 0.5) * wide, LOW / 2, 0]
      );
    }
  }

  m.box([long + (isOpen ? 0 : 0.06), 0.13, 0.26], HOUSE.oak, {
    at: [long / 2, LOW + 0.06, 0],
    bevel: 0.03,
    top: HOUSE.oakPale,
  });
};

const frame = (kit: HouseKit, w: number) => {
  const { blot, m } = kit;
  const { d, high } = ROOM;
  const [x, z] = [w / 2, d / 2];

  blot([0, 0], [w * 1.15, d * 1.2], 0.42);
  m.box([w + 0.1, 0.1, d + 0.1], HOUSE.petrol, {
    at: [0, 0.03, 0],
    bevel: 0.03,
    top: both(0xd4_e4_e0, 0x7c_a4_a4),
  });

  m.box([w, high, 0.2], HOUSE.oak, { at: [0, high / 2, -z + 0.1] });
  m.box([0.2, high, d], HOUSE.oak, { at: [x - 0.1, high / 2, 0] });
  m.box([w + 0.12, 0.18, 0.32], HOUSE.petrol, {
    at: [0, high + 0.09, -z + 0.1],
    bevel: 0.03,
  });
  m.box([0.32, 0.18, d + 0.12], HOUSE.petrol, {
    at: [x - 0.1, high + 0.09, 0],
    bevel: 0.03,
  });

  m.group({ at: [-x, 0, z - POST / 2] }, () => {
    railed(kit, w - 0.2, { bays: Math.max(2, Math.round(w / 2.2)) });
  });
  m.group(
    { at: [-x + POST / 2, 0, d / 2 - DOOR], turn: [0, PI / 2, 0] },
    () => {
      railed(kit, d - DOOR - 0.2, { bays: 1, isOpen: true });
    }
  );
};

const screen = ({ atlas, m }: HouseKit, w: number) => {
  const at = [-w * 0.16, 1.55, -ROOM.d / 2 + 0.3] as const;

  m.box([1.9, 1.02, 0.14], HOUSE.petrolDark, { at, bevel: 0.04 });
  m.sign(1.68, 0.82, atlas.picture("board"), {
    at: [at[0], at[1], at[2] + 0.08],
    glow: 0.7,
  });
};

const label = ({ m, written }: HouseKit, w: number) => {
  const [x, y, z] = [w * 0.24, 1.72, -ROOM.d / 2 + 0.27] as const;

  m.box([1.5, 0.42, 0.1], HOUSE.petrolDark, { at: [x, y, z], bevel: 0.03 });
  written(WORDS.review, {
    at: [x, y, z + 0.058],
    glow: 1,
    high: 0.38,
    ink: both(0xe8_ff_fa, 0xa4_f0_ea),
    isOneLine: true,
    most: 1.36,
  });
};

const table = ({ blot, lamp, m }: HouseKit, x: number, w: number) => {
  const [wide, high] = [w - 1.3, TABLE.high];

  blot([x, 0], [wide * 1.15, 1.8], 0.42, 0.09);
  m.box([wide - 0.5, high - 0.2, 0.9], HOUSE.petrolDark, {
    at: [x, (high - 0.2) / 2 + 0.06, 0],
    bevel: 0.03,
  });
  m.box([wide, 0.2, 1.5], HOUSE.aqua, {
    at: [x, high - 0.13, 0],
    bevel: 0.04,
    glow: 0.75,
  });
  m.box([wide - 0.12, 0.05, 1.38], both(0xf4_ff_fc, 0xe2_ff_fa), {
    at: [x, high - 0.025, 0],
    shine: 0.95,
  });

  for (let at = -wide / 2 + 0.4; at < wide / 2; at += 1.25) {
    lamp([x + at, 0], 2, COOL, 0.8);
  }
};

/** The glass room with the lit table where a pull request waits to be looked over. */
export const reviewPiece = ({ site }: Floor) => {
  const { d, z } = ROOM;
  const { w, x } = site.room;
  const [middle, , deep] = tableIn(site);

  return {
    d,
    w,
    x,
    z,
    build: (kit) => {
      shifted(kit, [x + w / 2, 0, z + d / 2], (own) => {
        frame(own, w);
        screen(own, w);
        label(own, w);
      });
      shifted(kit, [middle, 0, deep], (own) => {
        table(own, 0, w);
      });
    },
    key: "scale",
  } satisfies Piece<HouseKit>;
};
