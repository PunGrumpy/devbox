import { HOUSE } from "@/world/hq/palette";
import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";

const SLAB = 2;
const PLANK = 0.25;

/** Terrazzo in large slabs, with chips of stone in it and a thin line of brass between. */
export const terrazzo = (pen: Pen, isNight: boolean) => {
  const css = (ink: number) => cssOf(inkAt(ink, isNight));

  for (let index = 0; index < (TILES / SLAB) ** 2; index += 1) {
    const x = (index % 2) * SLAB;
    const z = Math.floor(index / 2) * SLAB;

    pen.fillStyle = css(shade(HOUSE.floor, index % 3 === 0 ? 1.06 : 0.97));
    pen.fillRect(x, z, SLAB, SLAB);
  }

  for (let index = 0; index < 460; index += 1) {
    const size = 0.012 + chance(index * 7) * 0.026;

    pen.fillStyle = css(
      mix(
        HOUSE.floor,
        [HOUSE.cream, HOUSE.oakPale, HOUSE.aqua, 0x0a_1c_24][index % 4] ??
          HOUSE.cream,
        0.2 + chance(index) * 0.22
      )
    );
    pen.beginPath();
    pen.ellipse(
      chance(index * 3 + 1) * TILES,
      chance(index * 5 + 2) * TILES,
      size,
      size * (0.5 + chance(index * 11) * 0.5),
      chance(index * 13) * 3,
      0,
      7
    );
    pen.fill();
  }

  pen.fillStyle = css(mix(HOUSE.floor, HOUSE.brass, 0.42));

  for (let at = 0; at <= TILES; at += SLAB) {
    pen.fillRect(at - 0.012, 0, 0.024, TILES);
    pen.fillRect(0, at - 0.012, TILES, 0.024);
  }
};

/** Teak boards, each a little lighter or darker than the next. */
export const planks = (pen: Pen, isNight: boolean) => {
  const css = (ink: number) => cssOf(inkAt(ink, isNight));
  const count = Math.round(TILES / PLANK);

  for (let row = 0; row < count; row += 1) {
    const ink = shade(HOUSE.deck, 0.9 + chance(row * 7 + 3) * 0.16);
    const joint = chance(row * 13) * TILES;

    pen.fillStyle = css(ink);
    pen.fillRect(0, row * PLANK, TILES, PLANK);
    pen.fillStyle = css(shade(ink, 0.93));
    pen.fillRect(0, row * PLANK + PLANK * 0.4, TILES, 0.012);
    pen.fillStyle = css(shade(HOUSE.deck, 0.55));
    pen.fillRect(0, row * PLANK, TILES, 0.026);
    pen.fillRect(joint, row * PLANK, 0.024, PLANK);
  }
};
