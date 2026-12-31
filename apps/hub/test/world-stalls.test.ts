import { expect, test } from "bun:test";

import { OWN_CHOICES } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Box, Pose } from "@/world/engine/types";
import { nightMarket } from "@/world/market";
import { TARP_IDS } from "@/world/market/palette";
import { SITE } from "@/world/market/site";
import { marketTrade } from "@/world/market/trade";
import { sceneOf } from "@/world/scene";
import { buildPieces } from "@/world/town/build";
import { LENS } from "@/world/town/lens";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { atWork, thread } from "./support/work";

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

test("a stall that nobody is on is smaller than one with somebody, and has one place at its bench", () => {
  const scene = sceneOf(
    factsOf([atWork("busy", [thread("one")]), atWork("idle", [])])
  );

  const { lots, seats } = nightMarket.plan(scene, 1.5, null);

  const [busy, idle] = ["busy", "idle"].map((name) =>
    lots.find(({ room }) => room.name === name)
  );

  expect(idle?.w).toBeLessThan((busy?.w ?? 0) * 0.7);
  expect(idle?.d).toBeLessThan(busy?.d ?? 0);
  expect(idle?.benches[0]?.w).toBeLessThan((busy?.benches[0]?.w ?? 0) / 3);
  expect(seats.get("idle")?.bench).toEqual([]);
});

const NARROW = 0.9;

const hides = (
  { max, min }: Box,
  { x, y, z }: Pose,
  { high, yaw }: { readonly high: number; readonly yaw: number }
) => {
  const ahead = max[2] - z;
  const right = x - ahead * Math.tan(yaw);
  const up = y + high + (ahead * Math.tan(LENS.pitch)) / Math.cos(yaw);
  const isAcross = right > min[0] && right < max[0];

  return ahead > 0 && isAcross && up > min[1] && up < max[1];
};

const MIXED = [
  atWork("busy", [thread("one", { status: "failed" })]),
  atWork("idle", []),
  atWork("idle too", []),
];

const FLEETS = [
  ["twelve that are busy", crowdOn(12, 144), 1.3],
  ["one busy and two idle, on a phone", MIXED, 0.8],
  ["one busy and two idle, on a desk", MIXED, 1.6],
] as const;

test.each(FLEETS)(
  "no sign of a stall stands before who failed at the stall behind it, of %s",
  (_, machines, ratio) => {
    const town = nightMarket.plan(sceneOf(factsOf(machines)), ratio, null);
    const yaw = ratio < NARROW ? LENS.narrow : LENS.yaw;
    const signs = SITE.signsOf(town).slice(0, town.lots.length);

    const covered = [...town.seats].flatMap(([name, { front }]) => {
      const failed = front.at(-1);

      return [0, 0.5, 1].flatMap((high) =>
        failed !== undefined &&
        signs.some((sign) => hides(sign, failed, { high, yaw }))
          ? [`${name} at ${high}`]
          : []
      );
    });

    expect(covered).toEqual([]);
  }
);
