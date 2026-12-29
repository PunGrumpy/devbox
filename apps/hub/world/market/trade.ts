import type { Choices } from "@/lib/factory-look";
import { pickedOf } from "@/world/choices";
import { createMarketAtlas } from "@/world/market/atlas";
import { piecesOf } from "@/world/market/build";
import type { Stood } from "@/world/market/build";
import { fruitOf, FRUITS, PETS } from "@/world/market/choices";
import type { Fruit } from "@/world/market/choices";
import { SLIP } from "@/world/market/commons";
import {
  armGeometry,
  BUILDS,
  fruitGeometry,
  legGeometry,
} from "@/world/market/figures";
import { pavingOf, roadOf } from "@/world/market/ground";
import { createMarketKit } from "@/world/market/kit";
import { inRain, NEON_LIGHT, STREET, WET } from "@/world/market/neon";
import { LIGHT, MARKET, SUN } from "@/world/market/palette";
import {
  askGeometry,
  brokeGeometry,
  crateGeometry,
  parcelGeometry,
  tornGeometry,
} from "@/world/market/props";
import { tukTuk } from "@/world/market/tuktuk";
import type { Piece } from "@/world/town/kit";
import type { Character, Dress, Trade } from "@/world/town/trade";

const DISH = 1.66;

/** All that the market brings to a town. */
export const marketTrade = () => {
  const atlas = createMarketAtlas();

  const characterOf = (fruit: Fruit) =>
    ({
      build: BUILDS[fruit],
      geometry: (isFine) => fruitGeometry(fruit, atlas, isFine),
      id: fruit,
      isPale: fruit === "mangosteen",
    }) satisfies Character;

  const dress = ({ cast, paint, pet, sign, tone }: Choices) => {
    const isNeon = tone === "neon";

    const outfitted = ({ neon, ...piece }: Stood, index: number) =>
      ({
        ...piece,
        build: (kit) => {
          const own = neon ?? STREET[index % STREET.length] ?? STREET[0];

          piece.build(createMarketKit(kit, atlas, isNeon ? own : null));
        },
      }) satisfies Piece;

    const { pavers, road } = isNeon ? WET : MARKET;

    return {
      castOf: (app) => characterOf(pickedOf(FRUITS, cast[app], fruitOf(app))),
      grounds: [pavingOf(pavers), roadOf(road)],
      light: isNeon ? NEON_LIGHT : LIGHT,
      piecesOf: (town, rooms) =>
        piecesOf(town, rooms, {
          isNeon,
          paint,
          sign,
          pet: pickedOf(PETS, pet, "dog"),
        }).map(outfitted),
      tone: isNeon ? "neon" : "",
      toned: isNeon ? inRain : undefined,
    } satisfies Dress;
  };

  return {
    atlas,
    dress,
    dish: ({ scale: { x, z } }) => [x, DISH, z],
    ride: tukTuk(atlas),
    things: {
      arm: (isFine) => armGeometry(atlas, isFine),
      ask: () => askGeometry(atlas),
      broke: () => brokeGeometry(atlas),
      crate: () => crateGeometry(atlas),
      leg: (isFine) => legGeometry(atlas, isFine),
      parcel: () => parcelGeometry(atlas),
      torn: () => tornGeometry(atlas),
    },
    slips: {
      at: ({ slips: { x, z } }, index) => [
        x + (((index % SLIP.columns) + 0.5) / SLIP.columns - 0.5) * 1.32,
        SLIP.top - Math.floor(index / SLIP.columns) * SLIP.high,
        z + 0.012 + (index % 3) * 0.002,
      ],
      most: SLIP.columns * SLIP.rows,
      size: SLIP.wide,
    },
    sun: SUN,
  } satisfies Trade;
};
