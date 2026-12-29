import {
  CanvasTexture,
  LinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";

import type { Vec2 } from "@/world/engine/types";
import { chance } from "@/world/market/kit";
import type { Lamp } from "@/world/market/kit";
import {
  channelsOf,
  cssOf,
  inkAt,
  MARKET,
  mix,
  shade,
} from "@/world/market/palette";

const TILE = 512;
const STONE = 0.5;
const LAMPS = 256;
const AROUND = 2;

/** How many units one tile of the paving and of the road covers. */
export const TILES = 4;

const canvasOf = (size: number) => {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");

  canvas.width = size;
  canvas.height = size;

  if (pen === null) {
    throw new Error("This browser has no canvas to paint the ground on.");
  }

  return { canvas, pen };
};

const tiled = (canvas: HTMLCanvasElement) => {
  const texture = new CanvasTexture(canvas);

  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;

  return texture;
};

/** The paving blocks of every footpath in the city, two and two, turned. */
export const paintPaving = (isNight: boolean) => {
  const { canvas, pen } = canvasOf(TILE);
  const { alt, base, even, joint } = MARKET.pavers;
  const count = TILES / STONE;

  pen.fillStyle = cssOf(inkAt(joint, isNight));
  pen.fillRect(0, 0, TILE, TILE);
  pen.scale(TILE / TILES, TILE / TILES);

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

  return tiled(canvas);
};

export const paintRoad = (isNight: boolean) => {
  const { canvas, pen } = canvasOf(TILE);

  pen.fillStyle = cssOf(inkAt(MARKET.road, isNight));
  pen.fillRect(0, 0, TILE, TILE);
  pen.scale(TILE / TILES, TILE / TILES);

  for (let index = 0; index < 420; index += 1) {
    const size = 0.02 + chance(index + 9) * 0.05;
    const by = chance(index) > 0.5 ? 1.07 : 0.92;

    pen.fillStyle = cssOf(inkAt(shade(MARKET.road, by), isNight));
    pen.fillRect(
      chance(index * 1.7) * (TILES - size),
      chance(index * 2.3) * (TILES - size),
      size,
      size
    );
  }

  return tiled(canvas);
};

/** A picture from above of how much warm light falls where, for the shaders to read. */
export const createLampMap = () => {
  const { canvas, pen } = canvasOf(LAMPS);
  const texture = new CanvasTexture(canvas);

  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;

  return {
    texture,
    from: [-AROUND, -AROUND] satisfies Vec2,
    paint: (
      lamps: readonly Lamp[],
      [wide, deep]: Vec2,
      placeOf: (part: number, x: number, z: number) => Vec2
    ) => {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.globalCompositeOperation = "source-over";
      pen.fillStyle = "#000";
      pen.fillRect(0, 0, LAMPS, LAMPS);
      pen.globalCompositeOperation = "lighter";
      pen.scale(LAMPS / (wide + AROUND * 2), LAMPS / (deep + AROUND * 2));
      pen.translate(AROUND, AROUND);

      for (const { ink, part, power, radius, x, z } of lamps) {
        const [at, down] = placeOf(part, x, z);
        const light = pen.createRadialGradient(at, down, 0, at, down, radius);
        const rgb = channelsOf(ink).join(" ");

        light.addColorStop(0, `rgb(${rgb} / ${power})`);
        light.addColorStop(0.5, `rgb(${rgb} / ${power * 0.45})`);
        light.addColorStop(1, `rgb(${rgb} / 0)`);
        pen.fillStyle = light;
        pen.fillRect(at - radius, down - radius, radius * 2, radius * 2);
      }

      texture.needsUpdate = true;
    },
  };
};
