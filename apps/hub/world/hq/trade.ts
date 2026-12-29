import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { HOUSE_ACTS } from "@/world/hq/acts";
import { createHouseAtlas } from "@/world/hq/atlas";
import { piecesOf } from "@/world/hq/build";
import { PETS, STAFF, staffOf } from "@/world/hq/choices";
import { copter } from "@/world/hq/copter";
import {
  armGeometry,
  buildOf,
  legGeometry,
  MASK,
  staffGeometry,
} from "@/world/hq/figures";
import type { Floor } from "@/world/hq/floor";
import { planks, terrazzo } from "@/world/hq/ground";
import { createHouseKit } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { LOOKS } from "@/world/hq/looks";
import { slipAt } from "@/world/hq/pad";
import { LIGHT, SUN } from "@/world/hq/palette";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  moreThings,
  parcelGeometry,
  tornGeometry,
} from "@/world/hq/props";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

const TABLE = 0.88;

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
      castOf: (app, seed) => {
        const staff = pickedOf(STAFF, cast[app], staffOf(app));
        const looks = LOOKS[staff];
        const at = Math.floor(seed * looks.length * 0.999);
        const look = looks[at] ?? looks[0];

        return {
          build: buildOf(staff, look),
          geometry: (isFine) => staffGeometry(staff, look, atlas, isFine),
          id: `${staff}:${at}`,
          mask: MASK[staff] ?? undefined,
        } satisfies Character;
      },
      grounds: [terrazzo, planks],
      light: LIGHT,
      piecesOf: (floor, rooms) =>
        piecesOf(floor, rooms, {
          paint,
          sign,
          pet: pickedOf(PETS, pet, "cat"),
        }).map(outfitted),
      tone: "",
    }) satisfies Dress<Floor>;

  return {
    atlas,
    dress,
    hasCuts: true,
    acts: HOUSE_ACTS,
    dish: ({ scale: { x, z } }) => [x, TABLE, z + 0.06],
    ride: copter(atlas),
    slips: { at: slipAt, most: 10, size: 0.27 },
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
  } satisfies Trade<Floor>;
};
