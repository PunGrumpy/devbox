import { afterEach, describe, expect, jest, test } from "bun:test";

import { Group } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { Scene } from "@/world/engine/types";
import { nightMarket } from "@/world/market";
import { sceneOf } from "@/world/scene";
import type { Town } from "@/world/town/plan";

import { seeded } from "../../../packages/cli/test/search/search";
import { errorsIn } from "./support/errors";
import { crowdOn, factsOf } from "./support/facts";
import { BROKE, graphicsCard } from "./support/graphics-card";

const { cards } = graphicsCard();

const SEEDS = Array.from({ length: 40 }, (_, seed) => seed + 1);

const MOMENTS = [
  "while the fonts load",
  "while the shaders compile",
  "once it is open",
] as const;

interface Picture {
  choices: Choices;
  scene: Scene;
}

let close = () => {
  document.body.replaceChildren();
};

afterEach(() => {
  close();
});

const nothing = jest.fn<() => void>();

const turn = async () => {
  const { promise, resolve } = Promise.withResolvers<number>();

  requestAnimationFrame(resolve);
  await promise;
};

const sceneAt = (agents: number) => sceneOf(factsOf(crowdOn(2, agents)));

const signed = (sign: string) => ({ ...OWN_CHOICES, sign }) satisfies Choices;

const openSlowly = (hasOwnFonts: boolean) => {
  const fonts = Promise.withResolvers<undefined>();
  const opened = Promise.withResolvers<undefined>();
  const standing = Promise.withResolvers<undefined>();
  const holder = document.createElement("div");
  const start = { choices: signed("1"), scene: sceneAt(1) };
  const drawn: Picture = { ...start };
  const failed = jest.fn<() => void>();

  document.body.append(holder);

  const world = openWorld<Town>(
    {
      ...nightMarket,
      open: (choices) => {
        drawn.choices = choices;
        standing.resolve();

        return {
          dispose: nothing,
          draw: nothing,
          dress: (next) => {
            drawn.choices = next;
          },
          light: nothing,
          root: new Group(),
          set: (scene) => {
            drawn.scene = scene;
          },
          simplify: nothing,
        };
      },
      ready: async (scene) => {
        if (scene === start.scene || !hasOwnFonts) {
          await fonts.promise;
        }
      },
    },
    holder,
    { ...start, lit: { isNight: true, isStill: false, pace: "lively" } },
    {
      onFail: failed,
      onOver: nothing,
      onPick: nothing,
      onReady: opened.resolve,
    }
  );

  close = () => {
    world.close();
    document.body.replaceChildren();
  };

  return {
    drawn,
    failed,
    start,
    world,
    until: async (moment: (typeof MOMENTS)[number]) => {
      if (moment === "while the fonts load") {
        await turn();
      } else {
        fonts.resolve();
        await (moment === "once it is open" ? opened : standing).promise;
      }
    },
  };
};

describe("a world that breaks", () => {
  test("says so once, reports why, and draws no more", async () => {
    const { failed, until, world } = openSlowly(false);

    const errors = await errorsIn(async () => {
      await until("once it is open");
      expect(failed).not.toHaveBeenCalled();
      cards.at(-1)?.breaks();
      await turn();
      await turn();

      const { frames } = world.meter();

      await world.show(sceneAt(4), "cut");
      await turn();
      await turn();
      expect(world.meter().frames).toBe(frames);
    });

    expect(errors).toEqual([new Error(BROKE)]);
    expect(failed).toHaveBeenCalledTimes(1);
  });
});

describe("what a person sees once a world is open", () => {
  test.each(
    MOMENTS.flatMap((moment) => [
      [moment, "needs the same fonts", false] as const,
      [moment, "needs no font", true] as const,
    ])
  )("has a change that came %s and %s", async (moment, _, hasOwnFonts) => {
    const { drawn, until, world } = openSlowly(hasOwnFonts);
    const asked = { choices: signed("2"), scene: sceneAt(4) };

    await until(moment);

    const coming = [world.show(asked.scene, "cut"), world.dress(asked.choices)];

    await until("once it is open");
    await Promise.all(coming);
    await turn();
    expect(drawn).toEqual(asked);
  });

  test("is what was asked for last, whenever and in whatever order that came", async () => {
    const wrong = await Array.fromAsync(SEEDS, async (seed) => {
      const { chance, int } = seeded(seed);
      const { drawn, start, until, world } = openSlowly(chance(0.5));
      const asked: Picture = { ...start };
      const coming: Promise<void>[] = [];

      const ask = () => {
        if (chance(0.5)) {
          asked.scene = sceneAt(int(6));
          coming.push(world.show(asked.scene, "cut"));
        } else {
          asked.choices = signed(`${coming.length + 2}`);
          coming.push(world.dress(asked.choices));
        }
      };

      await Array.fromAsync(MOMENTS, async (moment) => {
        await until(moment);

        for (let left = int(3); left > 0; left -= 1) {
          ask();
        }
      });
      await Promise.all(coming);
      await turn();
      close();

      return drawn.scene === asked.scene && drawn.choices === asked.choices
        ? []
        : [seed];
    });

    expect(wrong.flat()).toEqual([]);
  });
});
