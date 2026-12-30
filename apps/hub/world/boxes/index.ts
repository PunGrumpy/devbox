import type { Choices } from "@/lib/factory-look";
import { RIDE } from "@/world/boxes/balloon";
import { FILES } from "@/world/boxes/fonts";
import { SITE } from "@/world/boxes/site";
import { boxTrade } from "@/world/boxes/trade";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { loadFonts } from "@/world/town/fonts";
import { planOf } from "@/world/town/plan";
import type { Town } from "@/world/town/plan";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * Box works: an open box for each machine, with another box on legs for each agent in it. What is up next
 * lies under the cork board, a pull request gets a stamp and waits on the steps, and merged work goes up
 * in a balloon.
 */
export const boxWorks: Skin<Town> = {
  body: bodyOf,
  lens: SITE.lens,
  open: (choices: Choices, crowd: number) =>
    openTown(boxTrade(), SITE.heights, choices, crowd),
  plan: planOf(SITE),
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens Box works in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(boxWorks, holder, start, told);
