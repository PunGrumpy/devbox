import { afterEach, describe, expect, test } from "bun:test";

import { SkinnedMesh, Vector3 } from "three";

import type { Run } from "@/world/engine/run";
import { sceneOf } from "@/world/scene";

import { factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { runOf } from "./support/runs";
import { atWork, thread } from "./support/work";
import { SKINS } from "./support/worlds";

graphicsCard();

const MACHINES = 12;
const LOW = 0.01;
const WIDE = [1100, 760] as const;
const NARROW = [560, 900] as const;

const fleet = (count: number) =>
  factsOf(
    Array.from({ length: count }, (_, index) =>
      atWork(`edge-${index + 1}`, [thread(`${index}`, { status: "running" })])
    )
  );

afterEach(() => {
  document.body.replaceChildren();
});

const flatIn = ({ root }: Run) => {
  const size = new Vector3();
  const flat: number[] = [];

  root.traverse((each) => {
    if (each instanceof SkinnedMesh && each.name === "") {
      for (const { matrixWorld } of each.skeleton.bones) {
        const { x, y, z } = size.setFromMatrixScale(matrixWorld);

        if (y < LOW) {
          flat.push(Math.max(x, z));
        }
      }
    }
  });

  return flat;
};

describe.each(SKINS)("in %s", (_, skin) => {
  test("nothing is left of a machine that has gone", () => {
    const run = runOf(skin, fleet(MACHINES), { isStill: true, view: WIDE });

    run.show(sceneOf(fleet(2)), "cut");
    run.draw(0);

    const flat = flatIn(run);

    expect(flat.length).toBeGreaterThan(0);
    expect(Math.max(...flat)).toBe(0);
  });

  test("nothing is left of what stood where the view was wider", () => {
    const run = runOf(skin, fleet(MACHINES), { isStill: true, view: WIDE });

    run.resize(...NARROW);
    run.draw(0);

    expect(Math.max(0, ...flatIn(run))).toBe(0);
  });
});
