import { mixed } from "@/world/engine/motion";
import type { Vec2 } from "@/world/engine/types";
import type { Block, Built } from "@/world/town/kit";
import type { Patch } from "@/world/town/plan";

/** Where a block is at this moment, how large, and how much of its height is up yet. */
export interface Placed {
  readonly d: number;
  readonly high: number;
  readonly w: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A block with where it was before the town was laid out again, and where it goes. */
export interface Going extends Built {
  readonly from: Placed;
  readonly to: Placed;
}

/** The block under `patch`, which has its middle and no corner. */
export const under = (key: string, { d, w, x, z }: Patch) =>
  ({ key, d, w, x: x - w / 2, z: z - d / 2 }) satisfies Block;

const at = ({ d, w, x, y = 0, z }: Block) =>
  ({ d, high: 1, w, x, y, z }) satisfies Placed;

export const placedAt = ({ from, to }: Going, settled: number) =>
  ({
    d: mixed(from.d, to.d, settled),
    high: mixed(from.high, to.high, settled),
    w: mixed(from.w, to.w, settled),
    x: mixed(from.x, to.x, settled),
    y: mixed(from.y, to.y, settled),
    z: mixed(from.z, to.z, settled),
  }) satisfies Placed;

/** The point of the ground where `x` and `z` of a block as it was built are now. */
export const pointIn = ({ block }: Going, now: Placed, [x, z]: Vec2) =>
  [
    now.x + ((x - block.x) * now.w) / block.w,
    now.z + ((z - block.z) * now.d) / block.d,
  ] satisfies Vec2;

/** How high what is at `y` of a block as it was built is now. */
export const heightIn = (
  { block: { y: foot = 0 } }: Going,
  now: Placed,
  y: number
) => now.y + (y - foot) * now.high;

/**
 * How each block in `built` goes to where it stands now. One that was there goes from where it was at that
 * moment, a new one comes up out of the ground, and one in `leaving` goes down into it.
 */
export const goingFrom = (
  built: readonly Built[],
  before: ReadonlyMap<string, Placed> | null,
  leaving: ReadonlySet<string>
) =>
  new Map(
    built.map(({ block, part }) => {
      const here = at(block);
      const from = before === null ? here : before.get(block.key);
      const start = from ?? { ...here, high: 0, y: 0 };

      const going = {
        block,
        part,
        from: start,
        to: leaving.has(block.key) ? { ...start, high: 0, y: 0 } : here,
      } satisfies Going;

      return [part, going] as const;
    })
  );
