import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Start, Told } from "@/world/engine/open";
import type { Scene, Skin } from "@/world/engine/types";
import { createPortAtlas } from "@/world/launch/atlas";
import { FILES } from "@/world/launch/fonts";
import { planYard } from "@/world/launch/plan";
import { RIDE } from "@/world/launch/rocket";
import { withShow } from "@/world/launch/show";
import { portTrade } from "@/world/launch/trade";
import { DEEP } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import { loadFonts } from "@/world/town/fonts";
import { LENS } from "@/world/town/lens";
import { bodyOf } from "@/world/town/poses";
import { openTown } from "@/world/town/stage";

/**
 * The launch site: a coast with a pad, a tower and a rocket. Each machine has a hangar where a part of a rocket is
 * built, work comes out of the tall hall, a pull request lies in the clean room under a lamp, and merged
 * work goes up.
 */
export const launchSite: Skin<Yard> = {
  body: bodyOf,
  lens: LENS,
  open: (choices: Choices, crowd: number) => {
    const atlas = createPortAtlas();
    const trade = portTrade(atlas);

    return withShow(atlas, () =>
      openTown(trade, { deep: DEEP, floor: 0, road: 0 }, choices, crowd)
    );
  },
  plan: planYard,
  ready: async ({ rooms }: Scene, { sign }: Choices) => {
    await loadFonts(FILES, [...rooms.map(({ name }) => name), sign ?? ""]);
  },
  ride: RIDE,
};

/** Opens the launch site in `holder`. */
export const open = (holder: HTMLElement, start: Start, told: Told) =>
  openWorld(launchSite, holder, start, told);
