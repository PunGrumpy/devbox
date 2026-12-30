import { stains } from "@/world/launch/land";
import { PORT } from "@/world/launch/palette";
import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";
import { ROUND } from "@/world/town/pen";

const SLAB = 2;
const GRAINS = 130;

/** Large slabs of concrete with a joint between them, and a stain here and there. */
export const slabs = (pen: Pen, isNight: boolean) => {
  const css = (by: number) => cssOf(inkAt(shade(PORT.concrete, by), isNight));

  for (let index = 0; index < (TILES / SLAB) ** 2; index += 1) {
    const [x, z] = [index % (TILES / SLAB), Math.floor(index / (TILES / SLAB))];

    pen.fillStyle = css((x + z) % 2 === 0 ? 1.02 : 0.98);
    pen.fillRect(x * SLAB, z * SLAB, SLAB, SLAB);
  }

  pen.globalAlpha = 0.35;
  pen.fillStyle = css(0.93);

  for (const { size, x, z } of stains) {
    pen.beginPath();
    pen.ellipse(x, z, size * 1.5, size, 0, 0, ROUND);
    pen.fill();
  }

  pen.globalAlpha = 1;
  pen.fillStyle = css(0.86);

  for (let at = 0; at <= TILES; at += SLAB) {
    pen.fillRect(at - 0.014, 0, 0.028, TILES);
    pen.fillRect(0, at - 0.014, TILES, 0.028);
  }
};

/** Sand with its grains, and the lines that the wind draws in it. */
export const beach = (pen: Pen, isNight: boolean) => {
  const css = (by: number) => cssOf(inkAt(shade(PORT.sand, by), isNight));

  pen.fillStyle = css(1);
  pen.fillRect(0, 0, TILES, TILES);
  pen.strokeStyle = css(0.94);
  pen.lineWidth = 0.05;

  for (let row = 0; row < 5; row += 1) {
    pen.beginPath();

    for (let x = 0; x <= TILES; x += 0.1) {
      const z =
        0.4 + row * 0.8 + Math.sin((x / TILES) * ROUND * 2 + row) * 0.09;

      if (x === 0) {
        pen.moveTo(x, z);
      } else {
        pen.lineTo(x, z);
      }
    }

    pen.stroke();
  }

  for (let grain = 0; grain < GRAINS; grain += 1) {
    pen.fillStyle = css(chance(grain) > 0.5 ? 0.88 : 1.08);
    pen.fillRect(
      chance(grain + 7) * TILES,
      chance(grain + 31) * TILES,
      0.035,
      0.035
    );
  }
};
