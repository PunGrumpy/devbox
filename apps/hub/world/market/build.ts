import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import type { Atlas } from "@/world/market/atlas";
import { under } from "@/world/market/blocks";
import {
  buildBoard,
  buildDog,
  buildFree,
  buildScale,
  buildShelves,
  buildSlips,
  overhead,
  street,
} from "@/world/market/commons";
import { createKit } from "@/world/market/kit";
import type { Piece } from "@/world/market/kit";
import { createMesher } from "@/world/market/mesher";
import { TARP_IDS, TARPS } from "@/world/market/palette";
import type { Market, Patch } from "@/world/market/plan";
import { lotPieces } from "@/world/market/stall";

/** All that stands still in `market`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  market: Market,
  rooms: readonly Room[],
  { paint, sign }: Pick<Choices, "paint" | "sign">
) => {
  const colours = coloursFor(
    rooms.map(({ name }) => name),
    TARP_IDS,
    paint
  );

  const byName = new Map(rooms.map((room) => [room.name, room]));
  const { board, d, lanes, lots, scale, shelves, slips, w } = market;

  const dog = {
    d: 1,
    w: 1,
    x: w * (lots.length === 0 ? 0.74 : 0.47),
    z: (lanes.at(-2) ?? lanes.at(-1) ?? 5) + 0.05,
  } satisfies Patch;

  return [
    ...street(market),
    ...overhead(w, sign),
    ...lots.flatMap((lot) =>
      lotPieces({
        ...lot,
        room: byName.get(lot.room.name) ?? lot.room,
        tarp: TARPS[colours.get(lot.room.name) ?? "blue"],
      })
    ),
    ...(lots.length > 0
      ? []
      : [
          {
            d,
            w,
            build: (kit) => {
              buildFree(kit, w);
            },
            key: "free",
            x: 0,
            z: 0,
          } satisfies Piece,
        ]),
    ...(board === null
      ? []
      : [
          {
            ...under("board", board),
            build: (kit) => {
              buildBoard(kit, board);
            },
          } satisfies Piece,
        ]),
    {
      ...under("shelves", shelves),
      build: (kit) => {
        buildShelves(kit, shelves);
      },
    },
    {
      ...under("scale", scale),
      build: (kit) => {
        buildScale(kit, scale);
      },
    },
    {
      ...under("slips", slips),
      build: (kit) => {
        buildSlips(kit, slips);
      },
    },
    {
      ...under("dog", dog),
      build: (kit) => {
        buildDog(kit, [dog.x, 0, dog.z]);
      },
    },
  ] satisfies readonly Piece[];
};

/** Builds `pieces` into one solid, with the lights and the dark that go with them. */
export const buildPieces = (
  atlas: Atlas,
  pieces: readonly Piece[],
  isCoarse: boolean
) => {
  const kit = createKit(createMesher(atlas.white, isCoarse), atlas);

  for (const { build, ...block } of pieces) {
    kit.piece(block, () => {
      build(kit);
    });
  }

  return {
    built: kit.built,
    fittings: kit.fittings,
    geometry: kit.m.build(),
    parts: kit.parts(),
  };
};

export type Solid = ReturnType<typeof buildPieces>;
