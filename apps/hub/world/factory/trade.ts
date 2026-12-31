import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { worksActs } from "@/world/factory/acts";
import type { Inks } from "@/world/factory/acts";
import { createWorksAtlas } from "@/world/factory/atlas";
import { inksOf, piecesOf } from "@/world/factory/build";
import { CREW, crewOf, PETS } from "@/world/factory/choices";
import {
  armGeometry,
  buildOf,
  crewGeometry,
  legGeometry,
  maskOf,
  shadeGeometry,
} from "@/world/factory/figures";
import { BELT } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { slabs } from "@/world/factory/ground";
import { createWorksKit } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { LOOKS } from "@/world/factory/looks";
import { LIGHT, SUN } from "@/world/factory/palette";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  moreThings,
  parcelGeometry,
  SLIGHT,
  tornGeometry,
} from "@/world/factory/props";
import { goodsTrain, tallyAt } from "@/world/factory/train";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

/** All that the factory brings to a town. */
export const worksTrade = () => {
  const atlas = createWorksAtlas();
  let inks: Inks = new Map();

  const outfitted = (piece: Piece<WorksKit>) =>
    ({
      ...piece,
      build: (kit) => {
        piece.build(createWorksKit(kit, atlas));
      },
    }) satisfies Piece;

  const dress = ({ cast, paint, pet, sign }: Choices) =>
    ({
      castOf: (app, seed) => {
        const crew = pickedOf(CREW, cast[app], crewOf(app));
        const looks = LOOKS[crew];
        const at = Math.floor(seed * looks.length * 0.999);
        const look = looks[at] ?? looks[0];

        return {
          build: buildOf(look),
          geometry: (isFine) => crewGeometry(crew, look, atlas, isFine),
          id: `${crew}:${at}`,
          mask: maskOf(crew),
        } satisfies Character;
      },
      grounds: [slabs, slabs],
      light: LIGHT,
      piecesOf: (hall, rooms) => {
        inks = inksOf(rooms, paint);

        return piecesOf(hall, inks, {
          sign,
          pet: pickedOf(PETS, pet, "cat"),
        }).map(outfitted);
      },
    }) satisfies Dress<Hall>;

  return {
    atlas,
    dress,
    acts: (hall) => worksActs(hall, inks),
    dish: ({ scale: { x, z } }) => [x, BELT.high, z + 0.1],
    ride: goodsTrain(atlas),
    slips: { at: tallyAt, most: 10, size: 0.34 },
    sun: SUN,
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      count: { at: [0, 0.79, 0.075], isRound: true, size: 0.86 },
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      more: moreThings(atlas),
      parcel: () => parcelGeometry(atlas),
      shade: () => shadeGeometry(atlas),
      slight: SLIGHT,
      torn: () => tornGeometry(atlas),
    },
  } satisfies Trade<Hall>;
};
