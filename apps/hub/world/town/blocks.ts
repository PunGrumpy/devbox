import { mixed } from "@/world/engine/motion";
import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Block, Built } from "@/world/town/kit";
import type { Patch } from "@/world/town/plan";

/** Where a block is at this moment, how large, and how much of its height is up yet. */
export interface Placed {
  readonly d: number;
  readonly high: number;
  readonly w: number;
  readonly x: number;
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

const at = ({ d, w, x, z }: Block, high: number) =>
  ({ d, high, w, x, z }) satisfies Placed;

export const placedAt = ({ from, to }: Going, settled: number) =>
  ({
    d: mixed(from.d, to.d, settled),
    high: mixed(from.high, to.high, settled),
    w: mixed(from.w, to.w, settled),
    x: mixed(from.x, to.x, settled),
    z: mixed(from.z, to.z, settled),
  }) satisfies Placed;

const NOTHING: Vec3 = [0, 0, 0];

/**
 * How large a block is now beside how it was built. One with no height is gone, and is nothing in width
 * either: flat, it would lie there as a line wherever the floor does not hide it.
 */
export const stretchOf = ({ block }: Going, { d, high, w }: Placed) =>
  high === 0 ? NOTHING : ([w / block.w, high, d / block.d] satisfies Vec3);

/** The point of the ground where `x` and `z` of a block as it was built are now. */
export const pointIn = ({ block }: Going, now: Placed, [x, z]: Vec2) =>
  [
    now.x + ((x - block.x) * now.w) / block.w,
    now.z + ((z - block.z) * now.d) / block.d,
  ] satisfies Vec2;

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
      const here = at(block, 1);
      const from = before === null ? here : before.get(block.key);
      const start = from ?? at(block, 0);

      const going = {
        block,
        part,
        from: start,
        to: leaving.has(block.key) ? { ...start, high: 0 } : here,
      } satisfies Going;

      return [part, going] as const;
    })
  );
