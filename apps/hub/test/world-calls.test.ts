import { afterEach, expect, test } from "bun:test";

import { InstancedMesh } from "three";
import type { Object3D } from "three";

import type { Scene } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { runOf } from "./support/runs";
import { SKINS } from "./support/worlds";

graphicsCard();

const MOST = 60;
const FRAMES = 200;
const STEP = 0.15;

const AGENTS = ["claude", "codex", "grok", "opencode", "devin", "agy", "x"];

const FACTS = factsOf(crowdOn(5, 36), [
  taskOn("edge-1", "1"),
  taskOn("edge-1", "2"),
]);

const { folks, ...SCENE } = sceneOf(FACTS);

const MIXED = {
  ...SCENE,
  folks: folks.map((each, at) => ({
    ...each,
    app: AGENTS[at % AGENTS.length] ?? each.app,
  })),
} satisfies Scene;

afterEach(() => {
  document.body.replaceChildren();
});

const callsFor = (each: Object3D) => {
  if (each.name === "shades") {
    return 1;
  }

  const isDrawn =
    each.visible &&
    (each instanceof InstancedMesh ? each.count > 0 : "isMesh" in each);

  if (!isDrawn) {
    return 0;
  }

  return each.castShadow ? 2 : 1;
};

test.each(SKINS)(
  "all kinds of agents at once take no more than 60 draw calls in %s",
  (_, skin) => {
    const run = runOf(skin, FACTS);
    let most = 0;

    run.show(MIXED, { walks: new Set() });

    for (let frame = 0; frame < FRAMES; frame += 1) {
      let calls = 0;

      run.step(STEP);
      run.draw(STEP);
      run.root.traverse((each) => {
        calls += callsFor(each);
      });
      most = Math.max(most, calls);
    }

    run.close();

    expect(most).toBeGreaterThan(20);
    expect(most).toBeLessThanOrEqual(MOST);
  }
);
