import { afterEach, describe, expect, test } from "bun:test";

import { InstancedMesh, Matrix4 } from "three";

import { AGENT_STATUSES } from "@/lib/agents";
import type { AgentStatus } from "@/lib/agents";
import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import type { Lit } from "@/world/engine/run";
import type { Scene } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT: Lit = { isNight: true, isStill: false, pace: "lively" };
const MOMENTS = 24;
const APART = 1.3;
const LIMBS = ["arms", "legs"];
const FACES = ["faces", "flat-faces"];

const NEEDS = ["blocked", "failed"] as const satisfies readonly AgentStatus[];

type Skin = (typeof SKINS)[number][1];

type Things = ReadonlyMap<string, InstancedMesh>;

afterEach(() => {
  document.body.replaceChildren();
});

const isMany = (each: unknown): each is InstancedMesh =>
  each instanceof InstancedMesh;

const nobody = () => {
  throw new Error("nobody points at the world");
};

const openRun = (skin: Skin, scene: Scene) => {
  const holder = document.createElement("div");

  document.body.append(holder);

  const run = createRun(
    skin,
    holder,
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  run.resize(1000, 760);
  run.open(scene, OWN_CHOICES);
  run.draw(0);

  return {
    goOn: () => {
      run.step(APART);
      run.draw(APART);
    },
    things: () => {
      const things = new Map<string, InstancedMesh>();

      run.root.traverse((each) => {
        if (isMany(each)) {
          things.set(each.name, each);
        }
      });

      return things;
    },
  };
};

const inEach = <Made>(make: (status: AgentStatus) => Made) =>
  new Map(AGENT_STATUSES.map((status) => [status, make(status)]));

const only = (status: AgentStatus, isHelper = false) => {
  const scene = sceneOf(factsOf(crowdOn(1, 1)));

  return {
    ...scene,
    folks: scene.folks.map((folk) => ({ ...folk, isHelper, status })),
  };
};

const countsIn = (things: Things) =>
  new Map([...things].map(([name, { count }]) => [name, count]));

const rounded = (parts: readonly number[]) =>
  parts.map((part) => Math.round(part * 1000)).join(" ");

const poseIn = (things: Things) => {
  const limbs = LIMBS.flatMap((name) => {
    const mesh = things.get(name);

    return Array.from({ length: mesh?.count ?? 0 }, (_, at) => {
      const limb = new Matrix4();

      mesh?.getMatrixAt(at, limb);

      return limb;
    });
  });

  const first = new Matrix4().copy(limbs[0] ?? new Matrix4()).invert();

  return limbs.map((limb) => rounded(limb.premultiply(first).toArray()));
};

const highOf = (things: Things) => {
  const limb = new Matrix4();

  things.get("legs")?.getMatrixAt(0, limb);

  return limb.getMaxScaleOnAxis();
};

const signIn = (things: Things) => {
  const faces = FACES.map((name) => {
    const mesh = things.get(name);

    return ["iCell", "iInk"].map((part) =>
      rounded(
        [...(mesh?.geometry.getAttribute(part).array ?? [])].slice(
          0,
          (mesh?.count ?? 0) * 4
        )
      )
    );
  });

  return JSON.stringify([faces, [...countsIn(things)]]);
};

const momentsOf = <Seen>(
  skin: Skin,
  scene: Scene,
  see: (things: Things) => Seen
) => {
  const { goOn, things } = openRun(skin, scene);

  return Array.from({ length: MOMENTS }, () => {
    goOn();

    return see(things());
  });
};

const sameIn = (seen: ReadonlyMap<AgentStatus, string>) =>
  [...Map.groupBy(seen, ([, each]) => each).values()].flatMap((group) =>
    group.length > 1 ? [group.map(([status]) => status)] : []
  );

const signsOf = (skin: Skin, wanted: AgentStatus) => {
  const all = [false, true].flatMap((isHelper) =>
    AGENT_STATUSES.map((status) => ({
      counts: countsIn(openRun(skin, only(status, isHelper)).things()),
      isWanted: status === wanted,
    }))
  );

  const isCount = (name: string, isWanted: boolean, count: number) =>
    all.every(
      (each) =>
        each.isWanted !== isWanted || (each.counts.get(name) ?? 0) === count
    );

  return [...new Set(all.flatMap(({ counts }) => [...counts.keys()]))].filter(
    (name) => isCount(name, true, 1) && isCount(name, false, 0)
  );
};

describe.each(SKINS)("somebody in %s", (_, skin) => {
  test("stands in each state as in no other, at any moment", () => {
    const poses = inEach((status) =>
      momentsOf(skin, only(status), (things) => poseIn(things).join("\n"))
    );

    const same = Array.from({ length: MOMENTS }, (_each, at) =>
      sameIn(
        new Map([...poses].map(([status, seen]) => [status, `${seen[at]}`]))
      )
    );

    expect(same).toEqual(same.map(() => []));
  });

  test("has in each state a face or a thing by it that no other state has", () => {
    const signs = inEach((status) =>
      momentsOf(skin, only(status), signIn).join("\n")
    );

    expect(sameIn(signs)).toEqual([]);
  });

  test("who holds the sign up is large, whoever sent it to work", () => {
    const [works, waits] = (["working", "blocked"] as const).map((status) =>
      [true, false].map((isHelper) =>
        highOf(openRun(skin, only(status, isHelper)).things())
      )
    );

    expect(works?.[0]).toBeLessThan(works?.[1] ?? 0);
    expect(waits?.[0]).toBeCloseTo(waits?.[1] ?? 0, 5);
  });

  test.each(NEEDS)(
    "that is %s has a sign, and there are as many as there are of those",
    (status) => {
      const signs = signsOf(skin, status);
      const scene = sceneOf(factsOf(crowdOn(4, 36)));
      const counts = countsIn(openRun(skin, scene).things());
      const some = scene.folks.filter((folk) => folk.status === status).length;

      expect(some).toBeGreaterThan(2);
      expect(signs).not.toEqual([]);
      expect(signs.map((name) => counts.get(name))).toEqual(
        signs.map(() => some)
      );
    }
  );
});
