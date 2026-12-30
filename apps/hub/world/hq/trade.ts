import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { houseActs } from "@/world/hq/acts";
import { createHouseAtlas } from "@/world/hq/atlas";
import { piecesOf } from "@/world/hq/build";
import { PETS, STAFF, staffOf } from "@/world/hq/choices";
import { copter } from "@/world/hq/copter";
import {
  armGeometry,
  buildOf,
  legGeometry,
  maskOf,
  shadeGeometry,
  staffGeometry,
} from "@/world/hq/figures";
import { TABLE } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { tiles } from "@/world/hq/ground";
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
  SLIGHT,
  parcelGeometry,
  tornGeometry,
} from "@/world/hq/props";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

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
          mask: maskOf(staff, look) ?? undefined,
        } satisfies Character;
      },
      grounds: [tiles, tiles],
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
    acts: houseActs,
    dish: ({ scale: { w, x, z } }) => [x - w / 2 + 1.2, TABLE.high, z],
    ride: copter(atlas),
    slips: { at: slipAt, most: 10, size: 0.32 },
    sun: SUN,
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      count: { at: [0, 0.79, 0.07], isRound: true, size: 0.93 },
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      more: moreThings(atlas),
      parcel: () => parcelGeometry(atlas),
      shade: () => shadeGeometry(atlas),
      slight: SLIGHT,
      torn: () => tornGeometry(atlas),
    },
  } satisfies Trade<Floor>;
};
