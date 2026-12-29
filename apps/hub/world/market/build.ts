import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import {
  buildBoard,
  buildFree,
  buildScale,
  buildShelves,
  buildSlips,
  overhead,
  street,
} from "@/world/market/commons";
import type { MarketKit } from "@/world/market/kit";
import { shuttered, TUBES } from "@/world/market/neon";
import { TARP_IDS, TARPS } from "@/world/market/palette";
import { buildPet } from "@/world/market/pets";
import type { PetId } from "@/world/market/pets";
import { petAt, ROAD } from "@/world/market/site";
import { lotPieces } from "@/world/market/stall";
import { under } from "@/world/town/blocks";
import type { Piece } from "@/world/town/kit";
import type { Ground, Lot } from "@/world/town/plan";

/** A piece of the market with the colour of the tubes that light it, where it has any. */
export interface Stood extends Piece<MarketKit> {
  readonly neon?: number;
}

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly isNeon: boolean;
  readonly pet: PetId;
}

/** All that stands still in `town`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  town: Ground,
  rooms: readonly Room[],
  { isNeon, paint, pet, sign }: Wants
) => {
  const colours = coloursFor(
    rooms.map(({ name }) => name),
    TARP_IDS,
    paint
  );

  const byName = new Map(rooms.map((room) => [room.name, room]));
  const { board, d, lots, scale, shelves, slips, w } = town;

  const lies = petAt(town);

  const lotOf = (lot: Lot) => {
    const colour = colours.get(lot.room.name) ?? "blue";
    const room = byName.get(lot.room.name) ?? lot.room;
    const tarp = isNeon ? shuttered(colour) : TARPS[colour];

    return lotPieces({ ...lot, room, tarp }).map(
      (piece) => ({ ...piece, neon: TUBES[colour] }) satisfies Stood
    );
  };

  return [
    ...street(town),
    ...overhead(w, sign),
    ...lots.flatMap(lotOf),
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
          } satisfies Piece<MarketKit>,
        ]),
    ...(board === null
      ? []
      : [
          {
            ...under("board", board),
            build: (kit) => {
              buildBoard(kit, board);
            },
          } satisfies Piece<MarketKit>,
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
    ...(pet === "none"
      ? []
      : [
          {
            ...under(`pet:${pet}`, lies),
            build: (kit) => {
              buildPet[pet](kit, [lies.x, ROAD, lies.z]);
            },
          } satisfies Piece<MarketKit>,
        ]),
  ] satisfies readonly Stood[];
};
