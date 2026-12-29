import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { FILES } from "@/world/hq/fonts";
import { DEEP, LENS, STOREYS } from "@/world/hq/house";
import type { House } from "@/world/hq/house";
import { planHouse } from "@/world/hq/plan";
import { houseTrade } from "@/world/hq/trade";
import { loadFonts } from "@/world/town/fonts";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * The headquarters: a house cut open, with a storey for each machine. Work that is up next lies in the
 * post room by the front door, a pull request on the long table beside it, and merged work goes up a
 * glass tube and leaves from the roof.
 */
export const headquarters: Skin<House> = {
  body: bodyOf,
  lens: LENS,
  open: (choices: Choices, crowd: number) =>
    openTown(
      houseTrade(),
      { deep: DEEP, floor: 0, road: 0, storeys: STOREYS },
      choices,
      crowd
    ),
  plan: planHouse,
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: { away: 9, boards: 2 },
};

/** Opens the headquarters in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(headquarters, holder, start, told);
