import { afterEach, describe, expect, test } from "bun:test";

import { Raycaster, SkinnedMesh, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import type { Sight } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { atWork, thread } from "./support/work";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT = { isNight: false, isStill: true, pace: "lively" } as const;
const FLEETS = [0, 1, 2, 3, 4, 6, 9, 12];

const VIEWS = [
  [1000, 760],
  [390, 420],
] as const;

const TASKS = [taskOn("edge-1", "1"), taskOn("edge-1", "2")];
const NEAR = 0.8;
const UP = 0.2;

afterEach(() => {
  document.body.replaceChildren();
});

const fleetOf = (count: number) =>
  Array.from({ length: count }, (_, at) =>
    atWork(`edge-${at + 1}`, at % 3 === 2 ? [] : [thread(`${at}`)])
  );

const nobody = () => {
  throw new Error("nobody points at the world");
};

const opened = (
  skin: (typeof SKINS)[number][1],
  count: number,
  [wide, high]: (typeof VIEWS)[number]
) => {
  const holder = document.createElement("div");
  const start = { choices: OWN_CHOICES, lit: LIT };
  let sights: readonly Sight[] = [];

  document.body.append(holder);

  const { camera, draw, open, resize, root } = createRun(
    {
      ...skin,
      plan: (scene, ratio, before) => {
        const town = skin.plan(scene, ratio, before);

        ({ sights } = town);

        return town;
      },
    },
    holder,
    start,
    nobody
  );

  resize(wide, high);
  open(sceneOf(factsOf(fleetOf(count), TASKS)), OWN_CHOICES);
  draw(0);
  root.updateMatrixWorld(true);
  root.traverse((each) => {
    if (each instanceof SkinnedMesh) {
      each.computeBoundingSphere();
    }
  });

  return { camera, root, sights };
};

const petIn = (sights: readonly Sight[]) => {
  const box = sights.find(({ id }) => id === "pet")?.box;

  if (box === undefined) {
    throw new Error("This town has no place for a pet.");
  }

  const { max, min } = box;

  return new Vector3((min[0] + max[0]) / 2, min[1] + UP, (min[2] + max[2]) / 2);
};

describe.each(SKINS)("the pet of %s", (_, skin) => {
  test.each(FLEETS)("is in view among %i machines", (count) => {
    for (const view of VIEWS) {
      const { camera, root, sights } = opened(skin, count, view);
      const pet = petIn(sights);
      const way = pet.clone().sub(camera.position).normalize();

      const [first] = new Raycaster(camera.position, way).intersectObject(root);

      expect(first?.point.distanceTo(pet) ?? Number.NaN).toBeLessThan(NEAR);
    }
  });
});
