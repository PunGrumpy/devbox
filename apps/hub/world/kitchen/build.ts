import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import { petIn } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { PLATE_IDS, PLATES } from "@/world/kitchen/palette";
import { buildPet } from "@/world/kitchen/pets";
import type { PetId } from "@/world/kitchen/pets";
import { restPieces } from "@/world/kitchen/rests";
import { roomPieces } from "@/world/kitchen/room";
import { stovePiece } from "@/world/kitchen/stove";
import { streetPieces } from "@/world/kitchen/street";
import { tablePieces } from "@/world/kitchen/table";
import { thingPieces } from "@/world/kitchen/things";
import { tillPieces } from "@/world/kitchen/till";
import { WORDS } from "@/world/kitchen/words";
import type { Piece } from "@/world/town/kit";

const PET = 1.5;

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly pet: PetId;
}

/** All that stands still in `house`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  house: House,
  rooms: readonly Room[],
  { paint, pet, sign }: Wants
) => {
  const [x, z] = petIn(house.site);

  const colours = coloursFor(
    rooms.map(({ name }) => name),
    PLATE_IDS,
    paint
  );

  return [
    ...roomPieces(house, sign ?? WORDS.site),
    ...streetPieces(house),
    ...tillPieces(house),
    ...tablePieces(house),
    ...restPieces(house),
    ...thingPieces(house),
    ...house.stoves.map((stove) =>
      stovePiece(stove, PLATES[colours.get(stove.name) ?? "turmeric"])
    ),
    ...(pet === "none"
      ? []
      : [
          {
            build: (kit) => {
              kit.blot([x, z], [1.3, 1], 0.4);
              kit.m.group({ at: [x, 0, z], size: PET }, () => {
                shifted(kit, [0, 0, 0], buildPet[pet]);
              });
            },
            d: 1,
            key: `pet:${pet}`,
            w: 1,
            x: x - 0.5,
            z: z - 0.5,
          } satisfies Piece<HouseKit>,
        ]),
  ] satisfies readonly Piece<HouseKit>[];
};
