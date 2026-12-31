import { HOUSE } from "@/world/kitchen/palette";
import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";

const COUNT = 6;
const TILE = TILES / COUNT;
const SLAB = 1;

/** Old cement tiles, two tones of one colour in turn, with a joint between them. */
export const tiles = (pen: Pen, isNight: boolean) => {
  const css = (by: number) => cssOf(inkAt(shade(HOUSE.floor, by), isNight));

  pen.fillStyle = css(0.9);
  pen.fillRect(0, 0, TILES, TILES);

  for (let index = 0; index < COUNT ** 2; index += 1) {
    const [x, z] = [index % COUNT, Math.floor(index / COUNT)];
    const tone = (x + z) % 2 === 0 ? 1.03 : 0.95;

    pen.fillStyle = css(tone + (chance(index) - 0.5) * 0.03);
    pen.fillRect(
      x * TILE + 0.012,
      z * TILE + 0.012,
      TILE - 0.024,
      TILE - 0.024
    );
  }
};

/** The slabs of a pavement, some of which were laid anew. */
export const pavement = (pen: Pen, isNight: boolean) => {
  const css = (by: number) => cssOf(inkAt(shade(HOUSE.path, by), isNight));

  pen.fillStyle = css(0.84);
  pen.fillRect(0, 0, TILES, TILES);

  for (let index = 0; index < (TILES / SLAB) ** 2; index += 1) {
    const [x, z] = [index % (TILES / SLAB), Math.floor(index / (TILES / SLAB))];

    pen.fillStyle = css(0.96 + chance(index + 40) * 0.09);
    pen.fillRect(
      x * SLAB + 0.018,
      z * SLAB + 0.018,
      SLAB - 0.036,
      SLAB - 0.036
    );
  }
};
