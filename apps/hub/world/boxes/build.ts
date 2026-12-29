import type { Choices } from "@/lib/factory-look";
import { drawnBoard } from "@/world/boxes/blueprint";
import type { BoxKit } from "@/world/boxes/kit";
import { lotPieces } from "@/world/boxes/lot";
import { BOARD_IDS, BOARDS } from "@/world/boxes/palette";
import { buildPet } from "@/world/boxes/pets";
import type { PetId } from "@/world/boxes/pets";
import { petAt, ROAD } from "@/world/boxes/site";
import {
  buildBoard,
  buildFirst,
  buildShelves,
  buildSlips,
  buildStamp,
  overhead,
  yard,
} from "@/world/boxes/yard";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import { under } from "@/world/town/blocks";
import type { Piece } from "@/world/town/kit";
import type { Ground } from "@/world/town/plan";

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly isDrawn: boolean;
  readonly pet: PetId;
}

/** All that stands still in `town`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  town: Ground,
  rooms: readonly Room[],
  { isDrawn, paint, pet, sign }: Wants
) => {
  const colours = coloursFor(
    rooms.map(({ name }) => name),
    BOARD_IDS,
    paint
  );

  const byName = new Map(rooms.map((room) => [room.name, room]));
  const { board, d, lots, scale, shelves, slips, w } = town;

  const lies = petAt(town);

  return [
    ...yard(town),
    overhead(w, sign),
    ...lots.flatMap((lot) => {
      const colour = colours.get(lot.room.name) ?? "kraft";

      return lotPieces({
        ...lot,
        made: isDrawn ? drawnBoard(colour) : BOARDS[colour],
        room: byName.get(lot.room.name) ?? lot.room,
      });
    }),
    ...(lots.length > 0
      ? []
      : [
          {
            d,
            w,
            build: (kit) => {
              buildFirst(kit, w);
            },
            key: "first",
            x: 0,
            z: 0,
          } satisfies Piece<BoxKit>,
        ]),
    ...(board === null
      ? []
      : [
          {
            ...under("board", board),
            build: (kit) => {
              buildBoard(kit, board);
            },
          } satisfies Piece<BoxKit>,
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
        buildStamp(kit, scale);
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
          } satisfies Piece<BoxKit>,
        ]),
  ] satisfies readonly Piece<BoxKit>[];
};
