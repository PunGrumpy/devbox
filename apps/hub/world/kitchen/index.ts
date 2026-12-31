import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { createHouseAtlas } from "@/world/kitchen/atlas";
import { RIDE } from "@/world/kitchen/bike";
import { DEEP } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { FILES } from "@/world/kitchen/fonts";
import { planHouse } from "@/world/kitchen/plan";
import { houseTrade } from "@/world/kitchen/trade";
import { loadFonts } from "@/world/town/fonts";
import { LENS } from "@/world/town/lens";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * The restaurant: an old shophouse with its front taken off. Each machine is a stove with a dish of its own,
 * what waits on the Board hangs over the till, a pull request is tasted at the long table, and merged work
 * leaves on the motorbike.
 */
export const restaurant: Skin<House> = {
  body: bodyOf,
  lens: LENS,
  open: (choices: Choices, crowd: number) =>
    openTown(
      houseTrade(createHouseAtlas()),
      { deep: DEEP, floor: 0, road: 0 },
      choices,
      crowd
    ),
  plan: planHouse,
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens the restaurant in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(restaurant, holder, start, told);
