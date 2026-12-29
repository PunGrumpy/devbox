import { InstancedMesh, Matrix4, SkinnedMesh, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import type { Run } from "@/world/engine/run";
import type { Skin, Vec3 } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";
import type { Facts } from "@/world/scene";
import type { Town } from "@/world/town/plan";

/** How long one frame is, in seconds. */
export const STEP = 1 / 30;

/** A world that shows `facts` in a view of this size, and has drawn them once. */
export const runOf = (
  skin: Skin<Town>,
  facts: Facts,
  {
    choices = OWN_CHOICES,
    isStill = false,
    view: [wide, high] = [540, 620],
  }: {
    readonly choices?: typeof OWN_CHOICES;
    readonly isStill?: boolean;
    readonly view?: readonly [wide: number, high: number];
  } = {}
) => {
  const holder = document.createElement("div");
  const lit = { isStill, isNight: true, pace: "lively" } as const;

  document.body.append(holder);

  const run = createRun(skin, holder, { choices, lit }, () => {
    throw new Error("nobody points at the world");
  });

  run.resize(wide, high);
  run.open(sceneOf(facts), choices);
  run.draw(0);

  return run;
};

const isSkinned = (each: unknown): each is SkinnedMesh =>
  each instanceof SkinnedMesh;

/** What takes merged work away in `run`, and where it is. */
export const rideIn = ({ root }: Pick<Run, "root">) => {
  const ride = root.getObjectByName("ride");
  const [body] = isSkinned(ride) ? ride.skeleton.bones : [];

  if (!isSkinned(ride) || body === undefined) {
    throw new Error("nothing takes the merged work away");
  }

  return {
    at: () => new Vector3().setFromMatrixPosition(body.matrixWorld),
    ride,
  };
};

/** Where each of what is called `name` is in `run`, by the point `at` on it. */
export const placesOf = (
  { root }: Pick<Run, "root">,
  name: string,
  at: Vec3 = [0, 0, 0]
) => {
  const each = root.getObjectByName(name);
  const matrix = new Matrix4();

  if (!(each instanceof InstancedMesh)) {
    throw new TypeError(`nothing is called ${name}`);
  }

  return Array.from({ length: each.count }, (_, index) => {
    each.getMatrixAt(index, matrix);

    return new Vector3(...at).applyMatrix4(matrix);
  });
};
