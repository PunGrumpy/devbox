import { remember } from "@/lib/same";
import type { Box, Tile } from "@/lib/topology-boxes";
import type { Layout } from "@/lib/topology-layout";

/** What stands in each box and outside of all, by the id of the box or an empty name, as it is read. */
export interface Tree {
  readonly boxes: ReadonlyMap<string, readonly Box[]>;
  readonly tiles: ReadonlyMap<string, readonly Tile[]>;
}

/** The boxes and the icons of a layout from the top down, and of one row from the left. */
export const treeOf = remember(({ boxes, tiles }: Layout) => ({
  boxes: Map.groupBy(
    boxes.toSorted((a, b) => a.y - b.y || a.x - b.x),
    ({ parent }) => parent ?? ""
  ),
  tiles: Map.groupBy(
    [...tiles.values()].toSorted(
      (a, b) => a.top - b.top || a.centre - b.centre
    ),
    ({ parent }) => parent ?? ""
  ),
}));
