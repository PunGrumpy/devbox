import { HOUSE } from "@/world/hq/palette";
import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, shade } from "@/world/town/ink";
import type { Pen } from "@/world/town/pen";

const SLAB = 1;

/** Large tiles that are nearly one colour, with a joint between them that is seen by whoever looks. */
export const tiles = (pen: Pen, isNight: boolean) => {
  const css = (by: number) => cssOf(inkAt(shade(HOUSE.floor, by), isNight));

  for (let index = 0; index < (TILES / SLAB) ** 2; index += 1) {
    const [x, z] = [index % TILES, Math.floor(index / TILES)];

    pen.fillStyle = css((x + z) % 2 === 0 ? 1.018 : 0.982);
    pen.fillRect(x * SLAB, z * SLAB, SLAB, SLAB);
  }

  pen.fillStyle = css(0.92);

  for (let at = 0; at <= TILES; at += SLAB) {
    pen.fillRect(at - 0.011, 0, 0.022, TILES);
    pen.fillRect(0, at - 0.011, TILES, 0.022);
  }
};
