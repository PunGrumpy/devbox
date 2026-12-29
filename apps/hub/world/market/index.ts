import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { FILES } from "@/world/market/fonts";
import { SITE } from "@/world/market/site";
import { marketTrade } from "@/world/market/trade";
import { RIDE } from "@/world/market/tuktuk";
import { loadFonts } from "@/world/town/fonts";
import { planOf } from "@/world/town/plan";
import type { Town } from "@/world/town/plan";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * The night market: a stall for each machine, with a fruit in an apron for each agent on it. What is up
 * next lies on the shelves by the gate, a pull request goes over the scale that everybody trusts, and
 * merged work leaves in a tuk-tuk.
 */
export const nightMarket: Skin<Town> = {
  body: bodyOf,
  lens: SITE.lens,
  open: (choices: Choices, crowd: number) =>
    openTown(marketTrade(), SITE.heights, choices, crowd),
  plan: planOf(SITE),
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens the night market in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(nightMarket, holder, start, told);
