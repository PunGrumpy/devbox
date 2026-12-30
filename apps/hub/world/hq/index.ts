import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { RIDE } from "@/world/hq/copter";
import { DEEP } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { FILES } from "@/world/hq/fonts";
import { planFloor } from "@/world/hq/plan";
import { houseTrade } from "@/world/hq/trade";
import { loadFonts } from "@/world/town/fonts";
import { LENS } from "@/world/town/lens";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * The headquarters: the top floor of a tower with its roof taken off. Each machine has a corner with a
 * desk of its own, work comes up in the clock tower, a pull request lies on the lit table in the glass
 * room, and merged work is flown out from the landing pad.
 */
export const headquarters: Skin<Floor> = {
  body: bodyOf,
  lens: LENS,
  open: (choices: Choices, crowd: number) =>
    openTown(houseTrade(), { deep: DEEP, floor: 0, road: 0 }, choices, crowd),
  plan: planFloor,
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens the headquarters in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(headquarters, holder, start, told);
