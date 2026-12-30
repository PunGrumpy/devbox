import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { DEEP } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { FILES } from "@/world/factory/fonts";
import { planHall } from "@/world/factory/plan";
import { worksTrade } from "@/world/factory/trade";
import { RIDE } from "@/world/factory/train";
import { loadFonts } from "@/world/town/fonts";
import { LENS } from "@/world/town/lens";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * The factory line: a hall with one belt through all of it. New work comes down a spiral chute, each
 * machine has a cell with a tool of its own at the belt, a pull request goes through an arch of light and
 * waits after it, and merged work leaves on a small goods train along the front.
 */
export const factoryLine: Skin<Hall> = {
  body: bodyOf,
  lens: LENS,
  open: (choices: Choices, crowd: number) =>
    openTown(worksTrade(), { deep: DEEP, floor: 0, road: 0 }, choices, crowd),
  plan: planHall,
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens the factory line in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(factoryLine, holder, start, told);
