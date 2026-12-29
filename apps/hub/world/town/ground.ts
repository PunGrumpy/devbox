import {
  CanvasTexture,
  LinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";

import type { Vec2 } from "@/world/engine/types";
import { channelsOf } from "@/world/town/ink";
import type { Lamp } from "@/world/town/kit";
import type { Pen } from "@/world/town/pen";

const TILE = 512;
const LAMPS = 256;
const AROUND = 2;

/** How many units one tile of the ground covers. */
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

/** One tile of the ground, by day or once it is dark. `paint` has a pen that goes by the unit. */
export const tileOf = (paint: (pen: Pen, isNight: boolean) => void) =>
  ([false, true] as const).map((isNight) => {
    const { canvas, pen } = canvasOf(TILE);

    pen.scale(TILE / TILES, TILE / TILES);
    paint(pen, isNight);

    return tiled(canvas);
  });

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
