import { expect, test } from "bun:test";

import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { works } from "./support/worlds";

graphicsCard();

const MOST = 13;
const FAR = 13.9;
const RATIOS = [0.6, 1, 1.4, 2];

const COUNTS = Array.from({ length: MOST - 1 }, (_, index) => index + 1);
const FLEET = crowdOn(MOST, MOST * 4);

const sceneFor = (machines: typeof FLEET) => sceneOf(factsOf(machines));

test.each(RATIOS)(
  "a machine that comes to a hall of %d takes nobody further than one can follow",
  (ratio) => {
    let hall = works.plan(sceneFor(FLEET.slice(0, 1)), ratio, null);

    for (const count of COUNTS) {
      const next = works.plan(sceneFor(FLEET.slice(0, count + 1)), ratio, hall);

      const moved = [...hall.seats].flatMap(([name, { bench, rest }]) => {
        const now = next.seats.get(name);

        return [...bench, ...rest].map(({ x, z }, index) => {
          const to = [...(now?.bench ?? []), ...(now?.rest ?? [])][index];

          return Math.hypot((to?.x ?? 0) - x, (to?.z ?? 0) - z);
        });
      });

      expect([count, Math.max(...moved) < FAR]).toEqual([count, true]);
      hall = next;
    }
  }
);
