import { afterEach, expect, test } from "bun:test";

import { Raycaster, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { pointsOf, standingIn } from "./support/standing";
import { house, kitchen, port, works } from "./support/worlds";

graphicsCard();

const LIT = { isNight: false, isStill: true, pace: "lively" } as const;
const NEAR = 0.3;
const BESIDE = 1.25;

const FLEETS = [
  [1, 36],
  [2, 24],
  [4, 36],
  [5, 36],
  [9, 60],
  [12, 60],
  [1, 200],
  [12, 200],
] as const;

const VIEWS = [
  [540, 620],
  [1000, 760],
] as const;

const CASES = [
  ["the headquarters", house] as const,
  ["the factory line", works] as const,
  ["the restaurant", kitchen] as const,
  ["the launch site", port] as const,
].flatMap(([name, skin]) =>
  VIEWS.flatMap(([wide, high]) =>
    FLEETS.map(
      ([machines, agents]) =>
        [name, agents, machines, wide, high, skin] as const
    )
  )
);

afterEach(() => {
  document.body.replaceChildren();
});

test.each(CASES)(
  "in %s nothing stands before anybody who waits, with %d agents on %d machines in a view %d wide",
  (_, agents, machines, wide, high, skin) => {
    const holder = document.createElement("div");

    document.body.append(holder);

    const scene = sceneOf(
      factsOf(crowdOn(machines, agents), [taskOn("edge-1", "1")])
    );

    const start = { choices: OWN_CHOICES, lit: LIT };

    const run = createRun(skin, holder, start, () => {
      throw new Error("nobody points at the world");
    });

    run.resize(wide, high);
    run.open(scene, OWN_CHOICES);
    run.draw(0);

    const all = standingIn(run);
    const eye = run.camera.getWorldPosition(new Vector3());
    const signs = pointsOf(run, ["asks"], [0, 0.79, 0.1]);
    const waiting = [...signs, ...pointsOf(run, ["broken"], [0, 1, 0])];

    const faces = pointsOf(run, ["faces", "flat-faces"], [0, 0.42, 1]).filter(
      (face) =>
        waiting.some(
          (sign) => Math.hypot(sign.x - face.x, sign.z - face.z) < BESIDE
        )
    );

    const hidden = [...signs, ...faces].filter((at) => {
      const way = at.clone().sub(eye);

      const [first] = new Raycaster(
        eye,
        way.clone().normalize(),
        0,
        way.length() - NEAR
      ).intersectObject(all);

      return first !== undefined;
    });

    expect(signs.length).toBeGreaterThan(0);
    expect(faces.length).toBeGreaterThanOrEqual(waiting.length);
    expect(hidden.map(({ x, z }) => [x, z])).toEqual([]);
  }
);
