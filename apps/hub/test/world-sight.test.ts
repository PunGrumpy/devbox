import { afterEach, expect, test } from "bun:test";

import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  SkinnedMesh,
  Vector3,
} from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { house } from "./support/worlds";

graphicsCard();

const LIT = { isNight: false, isStill: true, pace: "lively" } as const;
const NEAR = 0.3;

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

const CASES = VIEWS.flatMap(([wide, high]) =>
  FLEETS.map(([machines, agents]) => [agents, machines, wide, high] as const)
);

afterEach(() => {
  document.body.replaceChildren();
});

const isSolid = (each: unknown): each is SkinnedMesh =>
  each instanceof SkinnedMesh && each.name !== "glass" && each.visible;

const standingIn = ({ root }: ReturnType<typeof createRun>) => {
  const corners: number[] = [];
  const point = new Vector3();

  root.traverse((each) => {
    if (isSolid(each)) {
      const { count } = each.geometry.getAttribute("position");
      const { index } = each.geometry;

      for (let at = 0; at < (index?.count ?? count); at += 1) {
        each.getVertexPosition(index?.getX(at) ?? at, point);
        corners.push(point.x, point.y, point.z);
      }
    }
  });

  const geometry = new BufferGeometry().setAttribute(
    "position",
    new Float32BufferAttribute(corners, 3)
  );

  return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
};

const pointsOf = (
  { root }: ReturnType<typeof createRun>,
  names: readonly string[],
  at: readonly [number, number, number]
) => {
  const points: Vector3[] = [];
  const matrix = new Matrix4();

  root.traverse((each) => {
    if (each instanceof InstancedMesh && names.includes(each.name)) {
      for (let index = 0; index < each.count; index += 1) {
        each.getMatrixAt(index, matrix);
        points.push(new Vector3(...at).applyMatrix4(matrix));
      }
    }
  });

  return points;
};

test.each(CASES)(
  "nothing stands before anybody who waits, with %d agents on %d machines in a view %d wide",
  (agents, machines, wide, high) => {
    const holder = document.createElement("div");

    document.body.append(holder);

    const scene = sceneOf(
      factsOf(crowdOn(machines, agents), [taskOn("edge-1", "1")])
    );

    const start = { choices: OWN_CHOICES, lit: LIT };

    const run = createRun(house, holder, start, () => {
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
        waiting.some((sign) => Math.hypot(sign.x - face.x, sign.z - face.z) < 1)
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
