import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";

/** Paving stones, `size` wide, each a little lighter or darker than the next. */
export const stonesOf =
  (ink: number, size: number) => (pen: Pen, isNight: boolean) => {
    pen.fillStyle = cssOf(inkAt(shade(ink, 0.84), isNight));
    pen.fillRect(0, 0, TILES, TILES);

    const count = Math.round(TILES / size);

    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        const by = 0.965 + chance(row * 17 + column * 5) * 0.07;

        pen.fillStyle = cssOf(inkAt(shade(ink, by), isNight));
        pen.fillRect(
          column * size + 0.014,
          row * size + 0.014,
          size - 0.028,
          size - 0.028
        );
      }
    }
  };
