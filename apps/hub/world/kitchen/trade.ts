import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { crewActs } from "@/world/kitchen/acts";
import { createHouseAtlas } from "@/world/kitchen/atlas";
import { motorbike } from "@/world/kitchen/bike";
import { piecesOf } from "@/world/kitchen/build";
import { CREW, crewOf, PETS } from "@/world/kitchen/choices";
import {
  armGeometry,
  buildOf,
  crewGeometry,
  legGeometry,
  shadeGeometry,
} from "@/world/kitchen/figures";
import { TABLE } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { pavement, tiles } from "@/world/kitchen/ground";
import { createHouseKit } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { LOOKS } from "@/world/kitchen/looks";
import { LIGHT, SUN } from "@/world/kitchen/palette";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  moreThings,
  parcelGeometry,
  SLIGHT,
  tornGeometry,
} from "@/world/kitchen/props";
import { SLIP, slipAt } from "@/world/kitchen/table";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

/** All that the restaurant brings to a town. */
export const kitchenTrade = () => {
  const atlas = createHouseAtlas();

  const outfitted = (piece: Piece<HouseKit>) =>
    ({
      ...piece,
      build: (kit) => {
        piece.build(createHouseKit(kit, atlas));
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
          build: buildOf(crew, look),
          geometry: (isFine) => crewGeometry(crew, look, atlas, isFine),
          id: `${crew}:${at}`,
          mask: look.mask,
        } satisfies Character;
      },
      grounds: [tiles, pavement],
      light: LIGHT,
      piecesOf: (house, rooms) =>
        piecesOf(house, rooms, {
          paint,
          sign,
          pet: pickedOf(PETS, pet, "dog"),
        }).map(outfitted),
    }) satisfies Dress<House>;

  return {
    atlas,
    dress,
    acts: crewActs,
    dish: ({ site: { table } }) => [table.x, TABLE.high, table.z],
    ride: motorbike(atlas),
    slips: { at: slipAt, ...SLIP },
    sun: SUN,
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      count: { at: [0, 0.74, 0.076], isRound: true, size: 0.78 },
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      more: moreThings(atlas),
      parcel: () => parcelGeometry(atlas),
      shade: () => shadeGeometry(atlas),
      slight: SLIGHT,
      torn: () => tornGeometry(atlas),
    },
  } satisfies Trade<House>;
};
