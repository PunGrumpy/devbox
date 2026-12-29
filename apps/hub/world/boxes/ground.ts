import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";

/** Plain board, with the fibres that are in it. */
export const boardOf = (ink: number) => (pen: Pen, isNight: boolean) => {
  pen.fillStyle = cssOf(inkAt(ink, isNight));
  pen.fillRect(0, 0, TILES, TILES);

  for (let index = 0; index < 260; index += 1) {
    const long = 0.05 + chance(index + 5) * 0.16;
    const by = chance(index) > 0.5 ? 1.05 : 0.95;

    pen.fillStyle = cssOf(inkAt(shade(ink, by), isNight));
    pen.fillRect(
      chance(index * 1.7) * (TILES - long),
      chance(index * 2.3) * TILES,
      long,
      0.012
    );
  }
};

/** Board seen from its ribbed side. */
export const ribbedOf = (ink: number) => (pen: Pen, isNight: boolean) => {
  pen.fillStyle = cssOf(inkAt(ink, isNight));
  pen.fillRect(0, 0, TILES, TILES);
  pen.fillStyle = cssOf(inkAt(shade(ink, 0.92), isNight));

  for (let index = 0; index < TILES * 8; index += 1) {
    pen.fillRect(index / 8, 0, 0.055, TILES);
  }
};

/** Drawing paper, with a line for each half and a stronger one for each two units. */
export const paperOf =
  (paper: number, thin: number, strong: number) =>
  (pen: Pen, isNight: boolean) => {
    pen.fillStyle = cssOf(inkAt(paper, isNight));
    pen.fillRect(0, 0, TILES, TILES);

    for (const [ink, step, wide] of [
      [thin, 0.5, 0.018],
      [strong, 2, 0.042],
    ] as const) {
      pen.fillStyle = cssOf(inkAt(ink, isNight));

      for (let at = 0; at < TILES; at += step) {
        pen.fillRect(at, 0, wide, TILES);
        pen.fillRect(0, at, TILES, wide);
      }
    }
  };
