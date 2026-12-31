import { WORKS } from "@/world/factory/palette";
import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, shade } from "@/world/town/ink";
import type { Pen } from "@/world/town/pen";

const SLAB = 2;

/** Poured concrete in large slabs, with a joint between them that is seen by whoever looks. */
export const slabs = (pen: Pen, isNight: boolean) => {
  const css = (by: number) => cssOf(inkAt(shade(WORKS.concrete, by), isNight));

  for (let index = 0; index < (TILES / SLAB) ** 2; index += 1) {
    const across = TILES / SLAB;
    const [x, z] = [index % across, Math.floor(index / across)];

    pen.fillStyle = css((x + z) % 2 === 0 ? 1.012 : 0.988);
    pen.fillRect(x * SLAB, z * SLAB, SLAB, SLAB);
  }

  pen.fillStyle = css(0.9);

  for (let at = 0; at <= TILES; at += SLAB) {
    pen.fillRect(at - 0.014, 0, 0.028, TILES);
    pen.fillRect(0, at - 0.014, TILES, 0.028);
  }
};
