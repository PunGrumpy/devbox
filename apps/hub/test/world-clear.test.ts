import { afterEach, describe, expect, test } from "bun:test";

import { Vector3 } from "three";
import type { PerspectiveCamera } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { cornersOf } from "@/world/engine/eye";
import { createRun } from "@/world/engine/run";
import type { Place, Scene } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT = { isNight: true, isStill: true, pace: "lively" } as const;
const TOOLS = 80;
const FADE = 160;
const ROUNDED = 1;

const VIEWS = [
  { fade: FADE, high: 794, wide: 780 },
  { fade: 0, high: 612, wide: 834 },
  { fade: 0, high: 468, wide: 390 },
  { fade: 0, high: 384, wide: 320 },
] as const;

const FLEETS = [1, 2, 4, 12];

type View = (typeof VIEWS)[number];

type Skin = (typeof SKINS)[number][1];

afterEach(() => {
  document.body.replaceChildren();
});

const nobody = () => {
  throw new Error("nobody points at the world");
};

const openIn = (own: Skin, { fade, high, wide }: View) => {
  let places: readonly Place[] = [];

  const skin = {
    ...own,
    plan: (...asked) => {
      const layout = own.plan(...asked);

      ({ places } = layout);

      return layout;
    },
  } satisfies Skin;

  const holder = document.createElement("div");

  holder.style.scrollPaddingBottom = `${TOOLS}px`;
  holder.style.scrollPaddingRight = `${fade}px`;
  document.body.append(holder);

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(wide, high);

  return { run, places: () => places };
};

const isUnder = (
  { box }: Place,
  camera: PerspectiveCamera,
  { fade, high, wide }: View
) =>
  cornersOf(box).some((corner) => {
    const { x, y } = new Vector3(...corner).project(camera);

    return (
      ((x + 1) / 2) * wide > wide - fade + ROUNDED ||
      ((1 - y) / 2) * high > high - TOOLS + ROUNDED
    );
  });

const coveredIn = (skin: Skin, scene: Scene, view: View) => {
  const { places, run } = openIn(skin, view);

  run.open(scene, OWN_CHOICES);

  const covered = places().filter((place) => {
    run.look({ id: place.id, kind: "place" });
    run.step(10);

    return isUnder(place, run.camera, view);
  });

  run.close();

  return covered.map(({ id }) => `${id} at ${view.wide}`);
};

describe.each(SKINS)("from near in %s", (_, skin) => {
  test.each(FLEETS)(
    "no fade and no tool lies over a place of a floor with %i machines",
    (count) => {
      const scene = sceneOf(factsOf(crowdOn(count, count * 12)));

      expect(VIEWS.flatMap((view) => coveredIn(skin, scene, view))).toEqual([]);
    }
  );
});
