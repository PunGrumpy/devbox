import { TILES } from "@/world/town/ground";
import { cssOf, inkAt, mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";

const STONE = 0.5;

/** The colours of the paving blocks: two that are laid in turn over a base, and the joints. */
export interface Pavers {
  readonly alt: number;
  readonly base: number;
  readonly even: number;
  readonly joint: number;
}

/** The paving blocks of every footpath in the city, two and two, turned. */
export const pavingOf =
  ({ alt, base, even, joint }: Pavers) =>
  (pen: Pen, isNight: boolean) => {
    const count = TILES / STONE;

    pen.fillStyle = cssOf(inkAt(joint, isNight));
    pen.fillRect(0, 0, TILES, TILES);

    for (let index = 0; index < count * count; index += 1) {
      const across = index % count;
      const down = Math.floor(index / count);
      const isAlt = (across + down) % 2 === 0;
      const x = across * STONE + 0.015;
      const y = down * STONE + 0.015;
      const by = 0.25 + chance(across * 13.3 + down * 7.7) * 0.35;

      pen.fillStyle = cssOf(inkAt(mix(base, isAlt ? alt : even, by), isNight));

      for (const half of [0, STONE / 2]) {
        pen.fillRect(
          isAlt ? x : x + half,
          isAlt ? y + half : y,
          isAlt ? STONE - 0.03 : STONE / 2 - 0.022,
          isAlt ? STONE / 2 - 0.022 : STONE - 0.03
        );
      }
    }
  };

/** The road, with the grain that asphalt has. */
export const roadOf = (ink: number) => (pen: Pen, isNight: boolean) => {
  pen.fillStyle = cssOf(inkAt(ink, isNight));
  pen.fillRect(0, 0, TILES, TILES);

  for (let index = 0; index < 420; index += 1) {
    const size = 0.02 + chance(index + 9) * 0.05;
    const by = chance(index) > 0.5 ? 1.07 : 0.92;

    pen.fillStyle = cssOf(inkAt(shade(ink, by), isNight));
    pen.fillRect(
      chance(index * 1.7) * (TILES - size),
      chance(index * 2.3) * (TILES - size),
      size,
      size
    );
  }
};
