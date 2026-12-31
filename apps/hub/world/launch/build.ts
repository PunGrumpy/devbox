import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import type { Room } from "@/world/engine/types";
import { bayPiece } from "@/world/launch/bay";
import { restPieces } from "@/world/launch/beach";
import { cleanPiece } from "@/world/launch/clean";
import { hallPiece, rackPiece } from "@/world/launch/hall";
import type { PortKit } from "@/world/launch/kit";
import {
  landPiece,
  mastPieces,
  roadPiece,
  seaPiece,
  shorePiece,
} from "@/world/launch/land";
import { boardPiece, padPiece } from "@/world/launch/pad";
import { BAY_IDS, BAYS } from "@/world/launch/palette";
import { PART_IDS } from "@/world/launch/parts";
import { buildPet } from "@/world/launch/pets";
import type { PetId } from "@/world/launch/pets";
import { pointPiece } from "@/world/launch/point";
import { thingPieces } from "@/world/launch/things";
import { WORDS } from "@/world/launch/words";
import { petIn, SAND } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import type { Piece } from "@/world/town/kit";

const PET = 1.45;

interface Wants extends Pick<Choices, "paint" | "sign"> {
  readonly pet: PetId;
}

/** All that stands still on `yard`, with the machines as they are in `rooms`, as a person has it. */
export const piecesOf = (
  yard: Yard,
  rooms: readonly Room[],
  { paint, pet, sign }: Wants
) => {
  const [x, z] = petIn(yard.site);
  const names = rooms.map(({ name }) => name);
  const colours = coloursFor(names, BAY_IDS, paint);
  const parts = coloursFor(names, PART_IDS, {});

  return [
    landPiece(yard),
    shorePiece(yard),
    seaPiece(yard),
    roadPiece(yard),
    ...mastPieces(yard),
    hallPiece(sign ?? WORDS.site),
    ...(yard.board === null ? [] : [rackPiece()]),
    pointPiece(yard),
    cleanPiece(yard),
    padPiece(yard),
    boardPiece(yard),
    ...restPieces(yard),
    ...thingPieces(yard),
    ...yard.bays.map((bay) =>
      bayPiece(bay, {
        ink: BAYS[colours.get(bay.name) ?? "azure"],
        part: parts.get(bay.name) ?? "nose",
      })
    ),
    ...(pet === "none"
      ? []
      : [
          {
            build: (kit) => {
              kit.blot([x, z], [1.2, 1.1], 0.36, SAND.y);
              kit.m.group({ at: [x, SAND.y, z], size: PET }, () => {
                buildPet[pet](kit);
              });
            },
            d: 1,
            key: `pet:${pet}`,
            w: 1,
            x: x - 0.5,
            z: z - 0.5,
          } satisfies Piece<PortKit>,
        ]),
  ] satisfies readonly Piece<PortKit>[];
};
