import { afterEach, describe, expect, test } from "bun:test";

import {
  Box3,
  InstancedMesh,
  Matrix4,
  Raycaster,
  SkinnedMesh,
  Vector3,
} from "three";
import type { Camera } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import type { Skin } from "@/world/engine/types";
import { sceneOf, walksOf } from "@/world/scene";
import type { Town } from "@/world/town/plan";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { house, SKINS } from "./support/worlds";

graphicsCard();

const STEP = 1 / 30;
const LASTS = 32;
const FASTEST = 30;
const SAMPLED = 4;
const VIEW = [540, 620] as const;

const SIGHTS = [
  { agents: 24, high: 800, machines: 2, dx: 0, dy: 0, wide: 1440 },
  { agents: 24, high: 620, machines: 2, dx: 400, dy: -400, wide: 540 },
  { agents: 24, high: 764, machines: 2, dx: -400, dy: -400, wide: 1060 },
  { agents: 200, high: 764, machines: 12, dx: 0, dy: 0, wide: 762 },
  { agents: 90, high: 620, machines: 30, dx: 0, dy: 0, wide: 540 },
  { agents: 200, high: 530, machines: 1, dx: 0, dy: 0, wide: 342 },
] as const;

afterEach(() => {
  document.body.replaceChildren();
});

const factsWith = (merged: number, machines = 2, agents = 24) => {
  let left = merged;

  return factsOf(
    crowdOn(machines, agents).map(({ t3Work, ...machine }) => ({
      ...machine,
      t3Work: t3Work && {
        ...t3Work,
        threads: t3Work.threads.map((each) => {
          if (left === 0 || each.pullRequest?.state !== "open") {
            return each;
          }

          left -= 1;

          return {
            ...each,
            pullRequest: { ...each.pullRequest, state: "merged" },
          };
        }),
      },
    }))
  );
};

const opened = (
  skin: Skin<Town>,
  isStill: boolean,
  [wide, high]: readonly [number, number] = VIEW,
  facts = factsWith(0)
) => {
  const holder = document.createElement("div");
  const lit = { isStill, isNight: true, pace: "lively" } as const;

  document.body.append(holder);

  const run = createRun(skin, holder, { choices: OWN_CHOICES, lit }, () => {
    throw new Error("nobody points at the world");
  });

  run.resize(wide, high);
  run.open(sceneOf(facts), OWN_CHOICES);
  run.draw(0);

  return run;
};

const isSkinned = (each: unknown): each is SkinnedMesh =>
  each instanceof SkinnedMesh;

const rideIn = ({ root }: ReturnType<typeof opened>) => {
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

const placesOf = (
  { root }: ReturnType<typeof opened>,
  name: string,
  at: readonly [number, number, number] = [0, 0, 0]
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

const show = (run: ReturnType<typeof opened>, merged: number) => {
  const [before, after] = [factsWith(0), factsWith(merged)];

  run.show(sceneOf(after), { walks: walksOf(before.pieces, after.pieces) });
};

const merging = (
  run: ReturnType<typeof opened>,
  count: number,
  each: (frame: number) => void
) => {
  show(run, count);

  for (let frame = 0; frame < LASTS / STEP; frame += 1) {
    run.step(STEP);
    run.draw(STEP);
    each(frame);
  }
};

test.each(SKINS)(
  "two merges at once are one ride that comes back empty in %s",
  (_, skin) => {
    const run = opened(skin, false);
    const { at, ride } = rideIn(run);
    const start = at();
    const trips: { readonly comes: number; readonly leaves: number }[] = [];
    let far = 0;
    let last = start;
    let loaded = 0;
    let wasSeen = true;

    merging(run, 2, () => {
      const here = at();

      const now = placesOf(run, "parcels").filter(
        (parcel) => parcel.distanceTo(here) < 1.6
      ).length;

      if (ride.visible && wasSeen) {
        far = Math.max(far, here.distanceTo(last));
      } else if (wasSeen) {
        trips.push({ comes: -1, leaves: loaded });
      } else if (ride.visible) {
        trips.push({ comes: now, leaves: -1 });
      }

      last = here;
      loaded = now;
      wasSeen = ride.visible;
    });

    expect(trips).toEqual([
      { comes: -1, leaves: 2 },
      { comes: 0, leaves: -1 },
    ]);
    expect(far).toBeLessThan(FASTEST * STEP);
    expect(at().distanceTo(start)).toBeLessThan(0.01);
    expect(loaded).toBe(0);
  }
);

const isInView = (ride: SkinnedMesh, camera: Camera) => {
  const seen = new Box3();
  const point = new Vector3();
  const { count } = ride.geometry.getAttribute("position");

  for (let at = 0; at < count; at += SAMPLED) {
    seen.expandByPoint(ride.getVertexPosition(at, point).project(camera));
  }

  return seen.max.x > -1 && seen.min.x < 1 && seen.max.y > -1 && seen.min.y < 1;
};

describe.each(SKINS)("what takes merged work away in %s", (_, skin) => {
  test.each(SIGHTS)(
    "is out of a picture of $wide by $high before it is gone, with $agents agents on $machines machines, turned by $dx and $dy",
    ({ agents, dx, dy, high, machines, wide }) => {
      const [before, after] = [0, 1].map((merged) =>
        factsWith(merged, machines, agents)
      );

      if (before === undefined || after === undefined) {
        throw new Error("there is no work to merge");
      }

      const run = opened(skin, false, [wide, high], before);
      const { at, ride } = rideIn(run);
      const start = at();
      const seen: boolean[] = [];
      let hasLeft = false;
      let last = false;

      run.show(sceneOf(after), { walks: walksOf(before.pieces, after.pieces) });

      for (let frame = 0; seen.length < 2 && frame < LASTS / STEP; frame += 1) {
        const wasVisible = ride.visible;

        run.step(STEP);

        if (hasLeft || frame % SAMPLED === 0) {
          run.draw(STEP);
        }

        if (!hasLeft && at().distanceTo(start) > 0.1) {
          hasLeft = true;
          run.drag(dx, dy);
        }

        if (wasVisible !== ride.visible) {
          seen.push(ride.visible ? isInView(ride, run.camera) : last);
        }

        last = hasLeft && ride.visible && isInView(ride, run.camera);
      }

      expect(seen).toEqual([false, false]);
    }
  );
});

test.each(SKINS)(
  "with reduced motion merged work is gone at once in %s",
  (_, skin) => {
    const run = opened(skin, true);
    const { at, ride } = rideIn(run);
    const start = at();
    const parcels = placesOf(run, "parcels").length;
    const slips = placesOf(run, "slips").length;

    show(run, 2);
    run.draw(0);

    expect(placesOf(run, "parcels")).toHaveLength(parcels - 2);
    expect(placesOf(run, "slips")).toHaveLength(slips + 2);
    expect(ride.visible).toBe(true);
    expect(at().distanceTo(start)).toBe(0);
  }
);

test("the helicopter never flies before anybody who waits", () => {
  const run = opened(house, false);
  const { ride } = rideIn(run);
  const eye = run.camera.getWorldPosition(new Vector3());
  const hidden: number[] = [];

  let seen = 0;

  merging(run, 2, (frame) => {
    if (frame % SAMPLED === 0 && ride.visible) {
      ride.computeBoundingSphere();

      const signs = placesOf(run, "asks", [0, 0.79, 0.1]);

      seen += signs.length;

      for (const sign of signs) {
        const way = sign.sub(eye);
        const far = way.length();

        if (
          new Raycaster(eye, way.normalize(), 0, far).intersectObject(ride)
            .length > 0
        ) {
          hidden.push(frame * STEP);
        }
      }
    }
  });

  expect(seen).toBeGreaterThan(0);
  expect(hidden).toEqual([]);
});
