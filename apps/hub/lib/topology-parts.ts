import type { Graph } from "@/lib/topology";
import type { Layout } from "@/lib/topology-layout";
import type { Scene } from "@/lib/topology-scene";
import type { Box } from "@/lib/topology-view";

/** Where the icon or the box `id` stands on the map, or null where the map has none. */
export const partIn = (
  { boxes, tiles }: Pick<Layout, "boxes" | "tiles">,
  id: string
) => {
  const tile = tiles.get(id);

  if (tile !== undefined) {
    const { centre, height, top, width } = tile;

    return { height, width, x: centre - width / 2, y: top } satisfies Box;
  }

  return boxes.find((box) => box.id === id) ?? null;
};

const TO_EDGE = 40;

/**
 * Where the icons of `ids` stand, each from the left edge of the machine that it is on, and up to
 * its right edge where that is near, so that nothing cuts the machine there.
 */
export const partsLit = (
  layout: Pick<Layout, "boxes" | "tiles">,
  ids: ReadonlySet<string>
) => {
  const byId = new Map(layout.boxes.map((box) => [box.id, box]));

  const blockOf = (parent: string | null) => {
    const box = parent === null ? undefined : byId.get(parent);

    return box?.kind === "zone" ? byId.get(box.parent ?? "") : box;
  };

  return [...layout.tiles.values()].flatMap(({ id, parent }) => {
    const part = ids.has(id) ? partIn(layout, id) : null;
    const block = blockOf(parent);

    if (part === null) {
      return [];
    }

    if (block?.kind !== "block") {
      return [part];
    }

    const x = Math.min(block.x, part.x);
    const end = part.x + part.width;
    const edge = block.x + block.width;

    return [
      {
        ...part,
        width: (edge - end < TO_EDGE ? edge : end) - x,
        x,
      } satisfies Box,
    ];
  });
};

/** The first of `ids` as the map is read from its top, or null where it has none of them. */
export const firstOf = (
  { sites }: Pick<Graph, "sites">,
  { blocks, devices, tops, yards }: Scene,
  ids: ReadonlySet<string>
) => {
  const thingsOn = new Map(
    sites.map(({ machine, things }) => [
      machine.id,
      [machine.id, ...things.map(({ id }) => id)],
    ])
  );

  return (
    [
      ...tops.map(({ id }) => id),
      "tailscale",
      ...devices.map(({ id }) => id),
      ...[...blocks, ...yards.flatMap(({ pieces }) => pieces)].flatMap(
        ({ id }) => thingsOn.get(id) ?? []
      ),
    ].find((id) => ids.has(id)) ?? null
  );
};
