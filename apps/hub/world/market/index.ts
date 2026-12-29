import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { LENS } from "@/world/market/drafts";
import { loadFonts } from "@/world/market/fonts";
import { planOf } from "@/world/market/plan";
import type { Market } from "@/world/market/plan";
import { bodyOf } from "@/world/market/poses";
import { openMarket } from "@/world/market/stage";
import { RIDE } from "@/world/market/tuktuk";

/**
 * The night market: a stall for each machine, with a fruit in an apron for each agent on it. What is up
 * next lies on the shelves by the gate, a pull request goes over the scale that everybody trusts, and
 * merged work leaves in a tuk-tuk.
 */
export const nightMarket: Skin<Market> = {
  body: bodyOf,
  lens: LENS,
  open: openMarket,
  plan: planOf,
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts([...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens the night market in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(nightMarket, holder, start, told);
