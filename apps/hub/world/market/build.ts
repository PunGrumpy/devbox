import type { Room } from "@/world/engine/types";
import type { Atlas } from "@/world/market/atlas";
import {
  buildBoard,
  buildDog,
  buildFree,
  buildGate,
  buildGround,
  buildPole,
  buildRoad,
  buildScale,
  buildShelves,
  buildSlips,
} from "@/world/market/commons";
import { createKit } from "@/world/market/kit";
import type { Block, Kit } from "@/world/market/kit";
import { createMesher } from "@/world/market/mesher";
import type { Lot, Market, Patch } from "@/world/market/plan";
import { buildBare, buildShut, buildStall } from "@/world/market/stall";

const cornerOf = (key: string, { d, w, x, z }: Patch) =>
  ({ key, d, w, x: x - w / 2, z: z - d / 2 }) satisfies Block;

export const lotKey = ({ room }: Pick<Lot, "room">) => `lot:${room.name}`;

const buildLot = (kit: Kit, lot: Lot) => {
  const { d, w, x, z } = lot;

  kit.block({ d, w, x, z, key: lotKey(lot) }, () => {
    if (lot.standing === "open") {
      buildStall(kit, lot);
    } else if (lot.standing === "off") {
      buildShut(kit, lot);
    } else {
      buildBare(kit, lot);
    }
  });
};

/** What the market is built from, beside its places. */
export interface Plot {
  /** Lots of machines that are gone, which are still to go down into the ground. */
  readonly leaving: readonly Lot[];
  readonly rooms: readonly Room[];
  readonly sign: string | null;
}

/** Builds all that stands still in `market`, in blocks, with the lights and the dark that go with it. */
export const buildMarket = (
  atlas: Atlas,
  market: Market,
  { leaving, rooms, sign }: Plot
) => {
  const kit = createKit(createMesher(atlas.white), atlas);
  const byName = new Map(rooms.map((room) => [room.name, room]));
  const { board, lanes, lots, road, scale, shelves, slips, w } = market;
  const deep = road.z + road.d / 2;

  kit.block({ w, d: deep, key: "ground", x: 0, z: 0 }, () => {
    buildGround(kit, market);
    buildRoad(kit, market);
  });
  kit.block({ w, d: 1, key: "back", x: 0, z: 0 }, () => {
    buildPole(kit, w);
    buildGate(kit, w, sign);
  });

  for (const lot of [...lots, ...leaving]) {
    buildLot(kit, { ...lot, room: byName.get(lot.room.name) ?? lot.room });
  }

  if (lots.length === 0) {
    kit.block({ w, d: market.d, key: "free", x: 0, z: 0 }, () => {
      buildFree(kit, w);
    });
  }

  if (board !== null) {
    kit.block(cornerOf("board", board), () => {
      buildBoard(kit, board);
    });
  }

  kit.block(cornerOf("shelves", shelves), () => {
    buildShelves(kit, shelves);
  });
  kit.block(cornerOf("scale", scale), () => {
    buildScale(kit, scale);
  });
  kit.block(cornerOf("slips", slips), () => {
    buildSlips(kit, slips);
  });

  const dog = {
    d: 1,
    w: 1,
    x: w * (lots.length === 0 ? 0.74 : 0.47),
    z: (lanes.at(-2) ?? lanes.at(-1) ?? 5) + 0.05,
  } satisfies Patch;

  kit.block(cornerOf("dog", dog), () => {
    buildDog(kit, [dog.x, 0, dog.z]);
  });

  return {
    blocks: kit.blocks,
    fittings: kit.fittings,
    geometry: kit.m.build(),
  };
};

export type Built = ReturnType<typeof buildMarket>;
