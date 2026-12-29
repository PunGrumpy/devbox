import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import type { Floor } from "@/world/hq/floor";
import { gardenPiece } from "@/world/hq/garden";
import type { HouseKit } from "@/world/hq/kit";
import { liftPiece } from "@/world/hq/lift";
import { padPiece } from "@/world/hq/pad";
import { SUITE_IDS, SUITES } from "@/world/hq/palette";
import { buildPet } from "@/world/hq/pets";
import type { PetId } from "@/world/hq/pets";
import { PET } from "@/world/hq/plan";
import { reviewPiece } from "@/world/hq/review";
import { teamPiece } from "@/world/hq/team";
import { towerPieces } from "@/world/hq/tower";
import { wallPieces } from "@/world/hq/wall";
import type { Piece } from "@/world/town/kit";

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly pet: PetId;
}

/** All that stands still on `floor`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  floor: Floor,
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
    ...towerPieces(),
    ...wallPieces(sign),
    liftPiece(),
    reviewPiece(),
    padPiece(),
    gardenPiece(),
    ...floor.corners.flatMap((corner) => {
      const room = byName.get(corner.name);

      return room === undefined
        ? []
        : [
            teamPiece({
              ...corner,
              room,
              suite: SUITES[colours.get(corner.name) ?? "sky"],
            }),
          ];
    }),
    ...(pet === "none"
      ? []
      : [
          {
            build: (kit) => {
              buildPet[pet](kit, [PET.x, PET.y, PET.z]);
            },
            d: 1,
            key: `pet:${pet}`,
            w: 1,
            x: PET.x - 0.5,
            z: PET.z - 0.5,
          } satisfies Piece<HouseKit>,
        ]),
  ] satisfies readonly Piece<HouseKit>[];
};
