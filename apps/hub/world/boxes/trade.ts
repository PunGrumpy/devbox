import type { Choices } from "@/lib/factory-look";
import { createBoxAtlas } from "@/world/boxes/atlas";
import { balloon } from "@/world/boxes/balloon";
import { BLUE_LIGHT, drawn, LINE, PAPER } from "@/world/boxes/blueprint";
import { piecesOf } from "@/world/boxes/build";
import { packOf, PACKS, PETS } from "@/world/boxes/choices";
import type { Pack } from "@/world/boxes/choices";
import {
  armGeometry,
  BUILDS,
  legGeometry,
  packGeometry,
} from "@/world/boxes/figures";
import { boardOf, paperOf, ribbedOf } from "@/world/boxes/ground";
import { createBoxKit } from "@/world/boxes/kit";
import type { BoxKit } from "@/world/boxes/kit";
import { LIGHT, SUN, WORKS } from "@/world/boxes/palette";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  parcelGeometry,
  tornGeometry,
} from "@/world/boxes/props";
import { LINE as SLIPS, slipAt } from "@/world/boxes/yard";
import { pickedOf } from "@/world/choices";
import type { Piece } from "@/world/town/kit";
import type { Toned } from "@/world/town/mesher";
import type { Character, Dress, Trade } from "@/world/town/trade";

const DISH = 0.585;

const asIs: Toned = (ink) => ink;

/** All that Box works brings to a town. */
export const boxTrade = () => {
  const atlas = createBoxAtlas();

  const dress = ({ cast, paint, pet, sign, tone }: Choices) => {
    const isDrawn = tone === "blueprint";
    const toned = isDrawn ? drawn : asIs;

    const outfitted = (piece: Piece<BoxKit>) =>
      ({
        ...piece,
        build: (kit) => {
          piece.build(createBoxKit(kit, atlas, toned));
        },
      }) satisfies Piece;

    const characterOf = (pack: Pack) =>
      ({
        build: BUILDS[pack],
        geometry: (isFine) => packGeometry(pack, atlas, { isFine, toned }),
        id: pack,
      }) satisfies Character;

    return {
      castOf: (app) => characterOf(pickedOf(PACKS, cast[app], packOf(app))),
      grounds: isDrawn
        ? [
            paperOf(PAPER.yard, PAPER.thin, PAPER.strong),
            paperOf(PAPER.road, PAPER.thin, PAPER.strong),
          ]
        : [boardOf(WORKS.yard), ribbedOf(WORKS.kraft)],
      light: isDrawn ? BLUE_LIGHT : LIGHT,
      line: isDrawn ? LINE : undefined,
      piecesOf: (town, rooms) =>
        piecesOf(town, rooms, {
          isDrawn,
          paint,
          sign,
          pet: pickedOf(PETS, pet, "cat"),
        }).map(outfitted),
      tone: isDrawn ? "blueprint" : "",
      toned: isDrawn ? drawn : undefined,
    } satisfies Dress;
  };

  return {
    atlas,
    dress,
    dish: ({ scale: { x, z } }) => [x, DISH, z + 0.04],
    ride: balloon(atlas),
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      parcel: () => parcelGeometry(atlas),
      torn: () => tornGeometry(atlas),
    },
    slips: { at: slipAt, most: SLIPS.most, size: SLIPS.wide },
    sun: SUN,
  } satisfies Trade;
};
