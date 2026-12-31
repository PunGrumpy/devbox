import { afterEach, expect, test } from "bun:test";

import { Mesh, Raycaster, SphereGeometry, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import { factoryLine } from "@/world/factory";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { pointsOf, standingIn } from "./support/standing";

graphicsCard();

const LIT = { isNight: false, isStill: true, pace: "lively" } as const;
const NEAR = 0.3;
const HEAD = { r: 0.52, y: 1.46 };

const VIEWS = [
  [390, 520],
  [960, 640],
] as const;

const CASES = VIEWS.flatMap(([wide, high]) =>
  Array.from({ length: 13 }, (_, at) => [at + 1, wide, high] as const)
);

afterEach(() => {
  document.body.replaceChildren();
});

test.each(CASES)(
  "one sees who waits at the factory line down to the feet, with %d machines in a view %d wide",
  (machines, wide, high) => {
    const holder = document.createElement("div");

    document.body.append(holder);

    const scene = sceneOf(
      factsOf(crowdOn(machines, machines * 9), [taskOn("edge-1", "1")])
    );

    const start = { choices: OWN_CHOICES, lit: LIT };

    const run = createRun(factoryLine, holder, start, () => {
      throw new Error("nobody points at the world");
    });

    run.resize(wide, high);
    run.open(scene, OWN_CHOICES);
    run.draw(0);

    const { seats } = factoryLine.plan(scene, wide / high, null);

    const resting = [...seats.values()].flatMap(({ rest }) =>
      rest.map(({ x, z }) => {
        const sitter = new Mesh(new SphereGeometry(HEAD.r));

        sitter.position.set(x, HEAD.y, z);
        sitter.updateMatrixWorld();

        return sitter;
      })
    );

    const all = [standingIn(run), ...resting];
    const eye = run.camera.getWorldPosition(new Vector3());

    const feet = pointsOf(run, ["mat"], [0, 0.08, 0.3]);

    const hidden = feet.filter((at) => {
      const way = at.clone().sub(eye);

      const [first] = new Raycaster(
        eye,
        way.clone().normalize(),
        0,
        way.length() - NEAR
      ).intersectObjects(all);

      return first !== undefined;
    });

    expect(feet.length).toBeGreaterThan(0);
    expect(hidden.map(({ x, z }) => [x, z])).toEqual([]);
  }
);
