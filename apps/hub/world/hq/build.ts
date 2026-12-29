import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import { gardenPieces } from "@/world/hq/garden";
import type { House } from "@/world/hq/house";
import type { HouseKit } from "@/world/hq/kit";
import { lobbyPieces } from "@/world/hq/lobby";
import { SUITE_IDS, SUITES } from "@/world/hq/palette";
import type { PetId } from "@/world/hq/pets";
import { shellPieces } from "@/world/hq/shell";
import { firstPiece, streetPieces } from "@/world/hq/street";
import { wingPieces } from "@/world/hq/suite";
import type { Piece } from "@/world/town/kit";

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly pet: PetId;
}

/** All that stands still at `house`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  house: House,
  rooms: readonly Room[],
  { paint, pet, sign }: Wants
) => {
  const colours = coloursFor(
    rooms.map(({ name }) => name),
    SUITE_IDS,
    paint
  );

  const byName = new Map(rooms.map((room) => [room.name, room]));

  return [
    ...shellPieces(house, sign),
    ...house.storeys.flatMap(({ wings }) =>
      wings.flatMap((wing, index) =>
        wingPieces({
          ...wing,
          hasNext: index < wings.length - 1,
          room: byName.get(wing.room.name) ?? wing.room,
          suite: SUITES[colours.get(wing.room.name) ?? "sky"],
        })
      )
    ),
    ...(house.lots.length === 0 ? [firstPiece(house)] : []),
    ...lobbyPieces(house),
    ...streetPieces(house, pet),
    ...gardenPieces(house),
  ] satisfies readonly Piece<HouseKit>[];
};
