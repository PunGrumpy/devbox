import { expect, test } from "bun:test";

import { OWN_CHOICES } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import { nightMarket } from "@/world/market";
import { TARP_IDS } from "@/world/market/palette";
import { marketTrade } from "@/world/market/trade";
import { sceneOf } from "@/world/scene";
import { buildPieces } from "@/world/town/build";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";

graphicsCard();

const MACHINES = crowdOn(9, 27);

const inksOf = (machines: typeof MACHINES, key: string) => {
  const { rooms, ...scene } = sceneOf(factsOf(machines));
  const town = nightMarket.plan({ ...scene, rooms }, 1, null);
  const { atlas, dress } = marketTrade();
  const pieces = dress(OWN_CHOICES).piecesOf(town, rooms);
  const own = pieces.filter((piece) => piece.key === key);
  const { geometry } = buildPieces(atlas, own, { isCoarse: true });
  const { aDay } = geometry.attributes;
  const corners = Array.from({ length: aDay?.count ?? 0 }, (_, at) => at);

  return new Set(
    corners.map((at) =>
      [0, 1, 2]
        .map((channel) => aDay?.getComponent(at, channel).toFixed(3))
        .join(" ")
    )
  );
};

test("a stall keeps its cloth when a machine before it is forgotten", () => {
  const [, ...rest] = MACHINES;

  const before = coloursFor(
    MACHINES.map(({ name }) => name),
    TARP_IDS,
    {}
  );

  const after = coloursFor(
    rest.map(({ name }) => name),
    TARP_IDS,
    {}
  );

  const kept = rest.filter(({ name }) => before.get(name) === after.get(name));

  expect(kept.length).toBeGreaterThan(5);

  for (const { name } of kept) {
    const key = `lot:${name}/roof`;

    expect([key, inksOf(rest, key)]).toEqual([key, inksOf(MACHINES, key)]);
  }
});
