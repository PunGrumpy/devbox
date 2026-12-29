import { afterEach, describe, expect, test } from "bun:test";

import { Box3, Raycaster, Vector3 } from "three";
import type { Camera, SkinnedMesh } from "three";

import type { Run } from "@/world/engine/run";
import { sceneOf, walksOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { placesOf, rideIn, runOf, STEP } from "./support/runs";
import { house, SKINS } from "./support/worlds";

graphicsCard();

const LASTS = 32;
const FASTEST = 30;
const SAMPLED = 4;
const OFF_PAD = 0.7;
const CLEARS = 1.5;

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

const show = (run: Run, merged: number) => {
  const [before, after] = [factsWith(0), factsWith(merged)];

  run.show(sceneOf(after), { walks: walksOf(before.pieces, after.pieces) });
};

const merging = (run: Run, count: number, each: (frame: number) => void) => {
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
    const run = runOf(skin, factsWith(0));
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

      const run = runOf(skin, before, { view: [wide, high] });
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
    const run = runOf(skin, factsWith(0), { isStill: true });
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
  const run = runOf(house, factsWith(0));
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

test("the helicopter is well over its pad before it goes anywhere, and comes down on it", () => {
  const run = runOf(house, factsWith(0));
  const { at, ride } = rideIn(run);
  const start = at();
  const ways: number[] = [];

  merging(run, 1, () => {
    const { x, y, z } = at().sub(start);

    if (ride.visible && Math.hypot(x, z) > OFF_PAD) {
      ways.push(y);
    }
  });
  run.close();

  expect(ways.length).toBeGreaterThan(0);
  expect(Math.min(...ways)).toBeGreaterThan(CLEARS);
});
