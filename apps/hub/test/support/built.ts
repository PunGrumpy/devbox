import { OWN_CHOICES } from "@/lib/factory-look";
import type { Choices } from "@/lib/factory-look";
import { clamp } from "@/world/engine/motion";
import type { Box, Scene, Skin } from "@/world/engine/types";
import { CHOICES } from "@/world/every";
import { factoryLine } from "@/world/factory";
import { worksTrade } from "@/world/factory/trade";
import { WORDS as WORKS } from "@/world/factory/words";
import { headquarters } from "@/world/hq";
import { houseTrade } from "@/world/hq/trade";
import { WORDS as HOUSE } from "@/world/hq/words";
import { restaurant } from "@/world/kitchen";
import { kitchenTrade } from "@/world/kitchen/trade";
import { WORDS as KITCHEN } from "@/world/kitchen/words";
import { launchSite } from "@/world/launch";
import { createPortAtlas } from "@/world/launch/atlas";
import { portTrade } from "@/world/launch/trade";
import { WORDS as PORT } from "@/world/launch/words";
import { nightMarket } from "@/world/market";
import { marketTrade } from "@/world/market/trade";
import { WORDS as MARKET } from "@/world/market/words";
import { buildPieces } from "@/world/town/build";
import type { Piece } from "@/world/town/kit";
import type { Town } from "@/world/town/plan";
import type { Trade } from "@/world/town/trade";

const isIn = ({ d, w, x, z }: Piece, { max, min }: Box) => {
  const [across, down] = [x + w / 2, z + d / 2];

  return (
    clamp(across, min[0], max[0]) === across &&
    clamp(down, min[2], max[2]) === down
  );
};

const builder =
  <Own extends Town>(skin: Skin<Own>, tradeOf: () => Trade<Own>) =>
  (scene: Scene, choices: Choices = OWN_CHOICES) => {
    const town = skin.plan(scene, 1, null);

    return (id: string | null) => {
      const { atlas, dress } = tradeOf();
      const pieces = dress(choices).piecesOf(town, scene.rooms);
      const box = town.places.find((place) => place.id === id)?.box;

      return buildPieces(
        atlas,
        box === undefined ? pieces : pieces.filter((each) => isIn(each, box)),
        { isCoarse: true }
      );
    };
  };

/**
 * Each world with what a person can pick there and with its words for the Board and for the pull requests.
 * `builder` takes a scene and hands back what builds all that stands on one place, or, for null, all
 * there is.
 */
export const BUILT = [
  {
    board: MARKET.board,
    builder: builder(nightMarket, marketTrade),
    choices: CHOICES.market,
    name: "the night market",
    review: MARKET.check,
  },
  {
    board: HOUSE.board,
    builder: builder(headquarters, houseTrade),
    choices: CHOICES.hq,
    name: "the headquarters",
    review: HOUSE.review,
  },
  {
    board: WORKS.board,
    builder: builder(factoryLine, worksTrade),
    choices: CHOICES.factory,
    name: "the factory line",
    review: WORKS.review,
  },
  {
    board: KITCHEN.board,
    builder: builder(restaurant, kitchenTrade),
    choices: CHOICES.restaurant,
    name: "the restaurant",
    review: KITCHEN.review,
  },
  {
    board: PORT.board,
    builder: builder(launchSite, () => portTrade(createPortAtlas())),
    choices: CHOICES.launch,
    name: "the launch site",
    review: PORT.review,
  },
] as const;
