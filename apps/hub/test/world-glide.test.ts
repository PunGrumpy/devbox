import { afterEach, describe, expect, test } from "bun:test";

import { InstancedMesh, Matrix4, SkinnedMesh, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import type { Machine } from "@/lib/machines";
import { createRun } from "@/world/engine/run";
import type { Vec3 } from "@/world/engine/types";
import { sceneOf, walksOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { atWork, thread } from "./support/work";
import { SKINS } from "./support/worlds";

graphicsCard();

const LIT = { isNight: true, isStill: false, pace: "lively" } as const;
const CELL = 0.3;
const FLAT = 0.02;
const HALFWAY = 0.3;
const NEAR = [-1, 0, 1];

const TASKS = [taskOn("edge-1", "1"), taskOn("edge-1", "2")];

afterEach(() => {
  document.body.replaceChildren();
});

const nobody = () => {
  throw new Error("nobody points at the world");
};

const holderOf = () => {
  const holder = document.createElement("div");

  document.body.append(holder);

  return holder;
};

const runOf = (
  skin: (typeof SKINS)[number][1],
  machines: readonly Machine[]
) => {
  const run = createRun(
    skin,
    holderOf(),
    { choices: OWN_CHOICES, lit: LIT },
    nobody
  );

  let facts = factsOf(machines, TASKS);

  run.resize(1000, 760);
  run.open(sceneOf(facts), OWN_CHOICES);
  run.draw(0);

  return {
    run,
    show: (next: readonly Machine[]) => {
      const was = facts;

      facts = factsOf(next, TASKS);
      run.show(sceneOf(facts), { walks: walksOf(was.pieces, facts.pieces) });
      run.draw(0);
    },
  };
};

const cellOf = ({ x, y, z }: Vector3, [right, up, front]: Vec3 = [0, 0, 0]) =>
  [
    Math.round(x / CELL) + right,
    Math.round(y / CELL) + up,
    Math.round(z / CELL) + front,
  ].join(" ");

const cornersOf = (mesh: SkinnedMesh) => {
  const { count } = mesh.geometry.getAttribute("position");

  return Array.from({ length: count }, (_, index) =>
    mesh.getVertexPosition(index, new Vector3())
  );
};

const thingsIn = (mesh: InstancedMesh) => {
  const { iInk: here } = mesh.geometry.attributes;
  const matrix = new Matrix4();

  return Array.from({ length: mesh.count }, (_, index) => {
    mesh.getMatrixAt(index, matrix);

    return {
      isHere: here !== undefined && here.getW(index) > 0,
      point: new Vector3().setFromMatrixPosition(matrix),
    };
  }).flatMap(({ isHere, point }) => (isHere ? [point] : []));
};

const isSolid = (each: unknown): each is SkinnedMesh =>
  each instanceof SkinnedMesh;

const isBatch = (each: unknown): each is InstancedMesh =>
  each instanceof InstancedMesh;

const pointsIn = ({ root }: ReturnType<typeof runOf>["run"]) => {
  const points: Vector3[] = [];

  root.traverseVisible((each) => {
    if (isSolid(each)) {
      points.push(...cornersOf(each));
    } else if (isBatch(each)) {
      points.push(...thingsIn(each));
    }
  });

  return points;
};

const AROUND = NEAR.flatMap((right) =>
  NEAR.flatMap((up) => NEAR.map((front) => [right, up, front] as const))
);

const jumpedFrom = (before: readonly Vector3[], after: readonly Vector3[]) => {
  const cells = new Set(before.map((point) => cellOf(point)));

  return after.filter(
    (point) =>
      Math.abs(point.y) > FLAT &&
      !AROUND.some((off) => cells.has(cellOf(point, off)))
  );
};

const working = (count: number) =>
  Array.from({ length: count }, (_, at) => thread(`w${at + 1}`));

const resting = (count: number) =>
  Array.from({ length: count }, (_, at) =>
    thread(`r${at + 1}`, { status: "idle" })
  );

const asks = (id: string) => thread(id, { status: "waiting" });

const sent = (id: string) =>
  thread(id, { pullRequest: { number: 7, state: "open" }, status: "idle" });

const OTHER = atWork("edge-2", [...working(3), asks("a1"), ...resting(6)]);

const BUSY = [
  atWork("edge-1", [...working(6), asks("a2"), ...resting(8)]),
  OTHER,
];

const cornersIn = ({ root }: ReturnType<typeof runOf>["run"]) => {
  const corners: Vector3[] = [];

  root.traverseVisible((each) => {
    if (isSolid(each)) {
      corners.push(...cornersOf(each));
    }
  });

  return corners;
};

describe.each(SKINS)("%s as it is laid out again", (_, skin) => {
  test("has nothing that stands still move where there are 70 machines", () => {
    const { run } = runOf(skin, crowdOn(70, 70));
    const before = cornersIn(run);
    let furthest = 0;

    run.step(HALFWAY);
    run.draw(HALFWAY);

    for (const [at, corner] of cornersIn(run).entries()) {
      furthest = Math.max(furthest, corner.distanceTo(before[at] ?? corner));
    }

    expect(furthest).toBeGreaterThan(0);
    expect(furthest).toBeLessThan(1);
  });

  test.each([
    [
      "an agent rests and brings its work to the scale",
      [
        atWork("edge-1", [
          ...working(5),
          sent("w6"),
          asks("a2"),
          ...resting(8),
        ]),
        OTHER,
      ],
    ],
    [
      "half of the agents of a stall are gone",
      [atWork("edge-1", [...working(2), asks("a2")]), OTHER],
    ],
    ["all agents of a stall are gone", [atWork("edge-1", []), OTHER]],
    ["a machine is gone", [OTHER]],
    ["machines come", [...BUSY, ...crowdOn(6, 20).slice(2)]],
  ])("has nothing jump where %s", (__, next) => {
    const { run, show } = runOf(skin, BUSY);
    const before = pointsIn(run);

    show(next);
    expect(jumpedFrom(before, pointsIn(run))).toHaveLength(0);

    run.step(HALFWAY);
    run.draw(HALFWAY);

    const halfway = pointsIn(run);

    show(BUSY);
    expect(jumpedFrom(halfway, pointsIn(run))).toHaveLength(0);
  });
});
