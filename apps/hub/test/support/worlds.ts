import { OWN_CHOICES } from "@/lib/factory-look";
import { boxWorks } from "@/world/boxes";
import type { Skin } from "@/world/engine/types";
import { headquarters } from "@/world/hq";
import { nightMarket } from "@/world/market";
import type { Town } from "@/world/town/plan";

/** `skin` as one of many towns: a layout goes back only to the world that made it. */
const amongTowns = <Own extends Town>({ open, plan, ...skin }: Skin<Own>) => {
  const made = new WeakMap<Town, Own>();

  const ownOf = (layout: Town) => {
    const own = made.get(layout);

    if (own === undefined) {
      throw new Error("another world made this layout");
    }

    return own;
  };

  return {
    ...skin,
    open: (...start) => {
      const { set, ...stage } = open(...start);

      return {
        ...stage,
        set: (scene, layout) => {
          set(scene, ownOf(layout));
        },
      };
    },
    plan: (scene, ratio, before) => {
      const own = plan(scene, ratio, before === null ? null : ownOf(before));

      made.set(own, own);

      return own;
    },
  } satisfies Skin<Town>;
};

/** The headquarters, among the other worlds. */
export const house = amongTowns(headquarters);

/** Each world a person can open. */
export const SKINS = [
  ["the night market", nightMarket],
  ["Box works", boxWorks],
  ["the headquarters", house],
] as const;

/** Each world in each of its tones. */
export const TOWNS = [
  ["the night market", nightMarket, OWN_CHOICES],
  ["the neon market", nightMarket, { ...OWN_CHOICES, tone: "neon" }],
  ["Box works", boxWorks, OWN_CHOICES],
  ["the blueprint", boxWorks, { ...OWN_CHOICES, tone: "blueprint" }],
  ["the headquarters", house, OWN_CHOICES],
] as const;
