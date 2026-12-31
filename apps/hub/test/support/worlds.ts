import type { Skin } from "@/world/engine/types";
import { factoryLine } from "@/world/factory";
import { headquarters } from "@/world/hq";
import { restaurant } from "@/world/kitchen";
import { launchSite } from "@/world/launch";
import { nightMarket } from "@/world/market";
import type { Town } from "@/world/town/plan";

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

/** The factory line, among the other worlds. */
export const works = amongTowns(factoryLine);

/** The restaurant, among the other worlds. */
export const kitchen = amongTowns(restaurant);

/** The launch site, among the other worlds. */
export const port = amongTowns(launchSite);

/** Each world a person can open. */
export const SKINS = [
  ["the night market", nightMarket],
  ["the headquarters", house],
  ["the factory line", works],
  ["the restaurant", kitchen],
  ["the launch site", port],
] as const;
