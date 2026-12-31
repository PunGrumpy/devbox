import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import { petIn } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import type { HouseKit } from "@/world/hq/kit";
import { liftPiece } from "@/world/hq/lift";
import { boardPiece, padPiece } from "@/world/hq/pad";
import { HOUSE, SUITE_IDS, SUITES } from "@/world/hq/palette";
import { buildPet } from "@/world/hq/pets";
import type { PetId } from "@/world/hq/pets";
import { reviewPiece } from "@/world/hq/review";
import { suitePiece } from "@/world/hq/suite";
import { thingPiece } from "@/world/hq/things";
import { towerPieces } from "@/world/hq/tower";
import type { Piece } from "@/world/town/kit";

const PET = 1.5;

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly pet: PetId;
}

/** All that stands still on `floor`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  floor: Floor,
  rooms: readonly Room[],
  { paint, pet, sign }: Wants
) => {
  const [x, z] = petIn(floor.site);

  const colours = coloursFor(
    rooms.map(({ name }) => name),
    SUITE_IDS,
    paint
  );

  return [
    ...towerPieces(floor, sign),
    liftPiece(),
    reviewPiece(floor),
    padPiece(floor),
    boardPiece(floor),
    ...floor.site.things.map(thingPiece),
    ...floor.suites.map((suite) =>
      suitePiece(suite, SUITES[colours.get(suite.name) ?? "marigold"])
    ),
    ...(pet === "none"
      ? []
      : [
          {
            build: (kit) => {
              kit.m.cyl(0.66, 0.14, HOUSE.petrol, {
                at: [x, 0.07, z],
                end: 0.6,
                sides: 18,
                top: HOUSE.cream,
              });
              kit.m.group({ at: [x, 0.13, z], size: PET }, () => {
                buildPet[pet](kit, [0, 0, 0]);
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
