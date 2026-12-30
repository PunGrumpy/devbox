import type { Lens } from "@/world/engine/types";

/**
 * The one angle that every world is seen from, so that a person who picks another keeps their bearings.
 * It is so far off that near and far are nearly one size: what stands at the back is as easy to read as
 * what stands in front, and lines that are parallel stay so.
 */
export const LENS = {
  fov: 7,
  narrow: 0.34,
  pitch: 0.6,
  yaw: 0.42,
} as const satisfies Lens;
