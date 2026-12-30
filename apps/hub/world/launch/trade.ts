import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { crewActs } from "@/world/launch/acts";
import type { PortAtlas } from "@/world/launch/atlas";
import { piecesOf } from "@/world/launch/build";
import { CREW, crewOf, PETS } from "@/world/launch/choices";
import {
  armGeometry,
  buildOf,
  crewGeometry,
  legGeometry,
  shadeGeometry,
} from "@/world/launch/figures";
import { beach, slabs } from "@/world/launch/ground";
import { createPortKit } from "@/world/launch/kit";
import type { PortKit } from "@/world/launch/kit";
import { LOOKS } from "@/world/launch/looks";
import { slipAt } from "@/world/launch/pad";
import { LIGHT, SUN } from "@/world/launch/palette";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  moreThings,
  parcelGeometry,
  SLIGHT,
  tornGeometry,
} from "@/world/launch/props";
import { rocket } from "@/world/launch/rocket";
import { BENCH } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

/** All that the launch site brings to a town. */
export const portTrade = (atlas: PortAtlas) => {
  const outfitted = (piece: Piece<PortKit>) =>
    ({
      ...piece,
      build: (kit) => {
        piece.build(createPortKit(kit, atlas));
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
          mask: "mask" in look ? look.mask : undefined,
        } satisfies Character;
      },
      grounds: [slabs, beach],
      light: LIGHT,
      piecesOf: (yard, rooms) =>
        piecesOf(yard, rooms, {
          paint,
          sign,
          pet: pickedOf(PETS, pet, "dog"),
        }).map(outfitted),
    }) satisfies Dress<Yard>;

  return {
    atlas,
    dress,
    acts: crewActs,
    dish: ({ scale: { x, z } }) => [x, BENCH.high, z],
    ride: rocket(atlas),
    slips: { at: slipAt, most: 10, size: 0.34 },
    sun: SUN,
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      count: { at: [0, 0.8, 0.084], isRound: true, size: 0.72 },
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      more: moreThings(atlas),
      parcel: () => parcelGeometry(atlas),
      shade: () => shadeGeometry(atlas),
      slight: SLIGHT,
      torn: () => tornGeometry(atlas),
    },
  } satisfies Trade<Yard>;
};
