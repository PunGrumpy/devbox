import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { HOUSE_ACTS } from "@/world/hq/acts";
import { createHouseAtlas } from "@/world/hq/atlas";
import { piecesOf } from "@/world/hq/build";
import { PETS, STAFF, staffOf } from "@/world/hq/choices";
import {
  armGeometry,
  BUILDS,
  legGeometry,
  MASK,
  staffGeometry,
} from "@/world/hq/figures";
import { stonesOf } from "@/world/hq/ground";
import type { House } from "@/world/hq/house";
import { createHouseKit } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE, LIGHT, SUN } from "@/world/hq/palette";
import { plane } from "@/world/hq/plane";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  moreThings,
  parcelGeometry,
  tornGeometry,
} from "@/world/hq/props";
import { slipAt } from "@/world/hq/shell";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

const TABLE = 0.77;

/** All that the headquarters brings to a town. */
export const houseTrade = () => {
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
      castOf: (app) => {
        const staff = pickedOf(STAFF, cast[app], staffOf(app));

        return {
          build: BUILDS[staff],
          geometry: (isFine) => staffGeometry(staff, atlas, isFine),
          id: staff,
          mask: MASK[staff] ?? undefined,
        } satisfies Character;
      },
      grounds: [stonesOf(HOUSE.pavement, 1), stonesOf(HOUSE.pavement, 0.5)],
      light: LIGHT,
      piecesOf: (house, rooms) =>
        piecesOf(house, rooms, {
          paint,
          sign,
          pet: pickedOf(PETS, pet, "cat"),
        }).map(outfitted),
      tone: "",
    }) satisfies Dress<House>;

  return {
    atlas,
    dress,
    hasCuts: true,
    acts: HOUSE_ACTS,
    dish: ({ scale: { x, z } }) => [x, TABLE, z + 0.06],
    ride: plane(atlas),
    slips: { at: slipAt, most: 9, size: 0.26 },
    sun: SUN,
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      more: moreThings(atlas),
      parcel: () => parcelGeometry(atlas),
      torn: () => tornGeometry(atlas),
    },
  } satisfies Trade<House>;
};
