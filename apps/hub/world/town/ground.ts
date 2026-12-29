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
import type { Storeys } from "@/world/town/plan";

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

const NEAR = 0.3;

const storeyOf = ({ first, rise }: Storeys, y: number) =>
  Math.max(-1, Math.floor((y + NEAR - first) / rise));

/**
 * A picture from above of how much warm light falls where, for the shaders to read. With `storeys` it is
 * two pictures, one under the other, and each storey reads the one that neither its neighbour over it
 * nor the one under it does.
 */
export const createLampMap = (storeys?: Storeys) => {
  const { canvas, pen } = canvasOf(LAMPS);
  const layers = storeys === undefined ? 1 : 2;

  canvas.height = LAMPS * layers;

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
      placeOf: (part: number, x: number, z: number) => Vec2,
      heightOf: (part: number, y: number) => number
    ) => {
      const across = wide + AROUND * 2;
      const along = deep + AROUND * 2;

      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.globalCompositeOperation = "source-over";
      pen.fillStyle = "#000";
      pen.fillRect(0, 0, LAMPS, LAMPS * layers);
      pen.globalCompositeOperation = "lighter";

      const layerOf = (part: number, y: number) =>
        storeys === undefined
          ? 0
          : Math.abs(storeyOf(storeys, heightOf(part, y)) % 2);

      for (const { ink, part, power, radius, x, y, z } of lamps) {
        const [at, down] = placeOf(part, x, z);
        const layer = layerOf(part, y);
        const light = pen.createRadialGradient(at, down, 0, at, down, radius);
        const rgb = channelsOf(ink).join(" ");

        light.addColorStop(0, `rgb(${rgb} / ${power})`);
        light.addColorStop(0.5, `rgb(${rgb} / ${power * 0.45})`);
        light.addColorStop(1, `rgb(${rgb} / 0)`);
        pen.save();
        pen.beginPath();
        pen.rect(0, layer * LAMPS, LAMPS, LAMPS);
        pen.clip();
        pen.translate(0, layer * LAMPS);
        pen.scale(LAMPS / across, LAMPS / along);
        pen.translate(AROUND, AROUND);
        pen.fillStyle = light;
        pen.fillRect(at - radius, down - radius, radius * 2, radius * 2);
        pen.restore();
      }

      texture.needsUpdate = true;
    },
  };
};
