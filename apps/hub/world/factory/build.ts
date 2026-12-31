import type { Choices } from "@/lib/factory-look";
import { coloursFor } from "@/world/colours";
import { seedOf } from "@/world/engine/motion";
import type { Room, Vec2 } from "@/world/engine/types";
import type { Inks } from "@/world/factory/acts";
import { beltPieces } from "@/world/factory/belt";
import { cellPiece } from "@/world/factory/cell";
import { chutePiece } from "@/world/factory/chute";
import { petIn } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { hallPieces } from "@/world/factory/hall";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { breathes } from "@/world/factory/motions";
import { PAINT_IDS, PAINTS } from "@/world/factory/palette";
import { buildPet, warmSack } from "@/world/factory/pets";
import type { PetId } from "@/world/factory/pets";
import { restPieces } from "@/world/factory/rests";
import { reviewPieces } from "@/world/factory/review";
import { TOOLS } from "@/world/factory/tools";
import { platePiece, talliesPiece, trackPieces } from "@/world/factory/train";
import { wallPieces } from "@/world/factory/walls";
import type { Piece } from "@/world/town/kit";

const toolOf = (name: string) =>
  Math.floor(seedOf(`${name} works`) * TOOLS.length);

interface Wants extends Pick<Choices, "sign"> {
  readonly pet: PetId;
}

/** The colour of each of `rooms`, with those that a person chose in `paint`. */
export const inksOf = (rooms: readonly Room[], paint: Choices["paint"]) => {
  const names = rooms.map(({ name }) => name);

  return new Map(
    [...coloursFor(names, PAINT_IDS, paint)].map(
      ([name, id]) => [name, PAINTS[id]] as const
    )
  ) satisfies Inks;
};

const housed = (kit: WorksKit, pet: Exclude<PetId, "none">) => {
  warmSack(kit);
  kit.mover(breathes, [0, 0.27, 0], () => {
    kit.m.group({ size: 1.6 }, () => {
      buildPet[pet](kit, [0, 0, 0]);
    });
  });
};

const petPiece = (pet: Exclude<PetId, "none">, [x, z]: Vec2) =>
  ({
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        housed(own, pet);
      });
    },
    d: 1,
    key: `pet:${pet}`,
    w: 1.2,
    x: x - 0.6,
    z: z - 0.5,
  }) satisfies Piece<WorksKit>;

/** All that stands still in `hall`, with the machines in the colours of `inks`, as a person has it. */
export const piecesOf = (hall: Hall, inks: Inks, { pet, sign }: Wants) =>
  [
    ...hallPieces(hall, sign),
    ...wallPieces(hall),
    chutePiece(),
    ...beltPieces(hall),
    ...reviewPieces(hall),
    ...hall.cells.map((cell) =>
      cellPiece(cell, inks.get(cell.name) ?? PAINTS.cobalt, toolOf(cell.name))
    ),
    ...restPieces(hall),
    ...trackPieces(hall),
    talliesPiece(hall),
    platePiece(hall),
    ...(pet === "none" ? [] : [petPiece(pet, petIn(hall.site))]),
  ] satisfies readonly Piece<WorksKit>[];
