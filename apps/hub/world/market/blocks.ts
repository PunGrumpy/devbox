import { mixed } from "@/world/engine/motion";
import type { Vec2 } from "@/world/engine/types";
import type { Block } from "@/world/market/kit";

/** Where a block is at this moment, how large, and how much of its height is up yet. */
export interface Placed {
  readonly d: number;
  readonly high: number;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** A block with where it was before the market was laid out again, and where it goes. */
export interface Going {
  readonly block: Block;
  readonly from: Placed;
  readonly to: Placed;
}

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

/** The point of the ground where `x` and `z` of a block as it was built are now. */
export const pointIn = ({ block }: Going, now: Placed, [x, z]: Vec2) =>
  [
    now.x + ((x - block.x) * now.w) / block.w,
    now.z + ((z - block.z) * now.d) / block.d,
  ] satisfies Vec2;

/**
 * How each of `blocks` goes to where it stands now. One that was there goes from where it was at that
 * moment, a new one comes up out of the ground, and one in `leaving` goes down into it.
 */
export const goingFrom = (
  blocks: readonly Block[],
  before: ReadonlyMap<string, Placed> | null,
  leaving: ReadonlySet<string>
) =>
  blocks.map((block) => {
    const here = at(block, 1);

    if (before === null) {
      return { block, from: here, to: here } satisfies Going;
    }

    const from = before.get(block.key) ?? at(block, 0);

    return {
      block,
      from,
      to: leaving.has(block.key) ? { ...from, high: 0 } : here,
    } satisfies Going;
  });
