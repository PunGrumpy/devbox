import { BufferAttribute, PlaneGeometry } from "three";
import type { BufferGeometry } from "three";

import type { Vec2, Vec3 } from "@/world/engine/types";
import { withParts } from "@/world/town/mesher";

/**
 * How large somebody is: how far it reaches to each side of its middle, how high that is, and its top.
 * `limb` is the colour of its arms and legs. The face of one that `isFlat` is on a flat front, which may
 * lean back by `slope`.
 */
export interface Build {
  /** Where its arms and its mark are, for one whose head stands on a body and is not all of it. */
  readonly chest?: { readonly middle: number; readonly reach: Vec3 };
  readonly isFlat?: boolean;
  readonly limb: number;
  readonly middle: number;
  readonly reach: Vec3;
  readonly slope?: number;
  readonly tall: number;
}

/** Gives a geometry that three.js made the colours of the mesher: plain white, with no glow. */
export const whitened = (geometry: BufferGeometry) => {
  const { count } = geometry.getAttribute("position");
  const day = new Uint8Array(count * 4).fill(255);
  const night = new Uint8Array(count * 4).fill(255);

  for (let index = 3; index < day.length; index += 4) {
    day[index] = 0;
    night[index] = 0;
  }

  return withParts(geometry, {
    aDay: new BufferAttribute(day, 4, true),
    aNight: new BufferAttribute(night, 4, true),
  });
};

/** A part of the skin of a ball that is 1 in every way, for a face or a mark to be on. */
export const patchGeometry = ({
  high,
  low,
  out,
  steps,
  yaw,
}: {
  readonly high: number;
  readonly low: number;
  readonly out: number;
  readonly steps: Vec2;
  readonly yaw: number;
}) => {
  const geometry = new PlaneGeometry(1, 1, ...steps);
  const places = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");

  for (let index = 0; index < places.count; index += 1) {
    const round = places.getX(index) * 2 * yaw;
    const up = low + (places.getY(index) + 0.5) * (high - low);

    const way = [
      Math.sin(round) * Math.cos(up),
      Math.sin(up),
      Math.cos(round) * Math.cos(up),
    ] as const;

    places.setXYZ(index, way[0] * out, way[1] * out, way[2] * out);
    normals.setXYZ(index, ...way);
  }

  return whitened(geometry);
};

/** The front of a box that is 1 in every way, or a part of it, for a face or a mark to be on. */
export const flatGeometry = ({
  high,
  low,
  wide,
}: {
  readonly high: number;
  readonly low: number;
  readonly wide: number;
}) => {
  const geometry = new PlaneGeometry(wide * 2, high - low);

  geometry.translate(0, (high + low) / 2, 1.012);

  return whitened(geometry);
};
