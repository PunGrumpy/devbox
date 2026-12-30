import { afterEach, describe, expect, test } from "bun:test";

import { Box3, BufferGeometry, Mesh, Vector3 } from "three";

import type { Run } from "@/world/engine/run";
import type { Vec3 } from "@/world/engine/types";

import { factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { eyesOn, placesOf, runOf } from "./support/runs";
import { atWork, thread } from "./support/work";
import { house, SKINS } from "./support/worlds";

graphicsCard();

const COUNT = 3;
const ENDS = [-1, 1] as const;
const PARTS = [-0.7, -0.35, 0, 0.35, 0.7];
const APART = 2;
const STANDS_OUT = 2;

const REQUESTS = factsOf([
  atWork(
    "edge-1",
    Array.from({ length: COUNT }, (_, number) =>
      thread(`${number}`, {
        pullRequest: { number, state: "open" },
        status: "idle",
      })
    )
  ),
]);

afterEach(() => {
  document.body.replaceChildren();
});

const sizeIn = ({ root }: Run) => {
  const parcels = root.getObjectByName("parcels");
  const cut: unknown = parcels instanceof Mesh ? parcels.geometry : null;

  if (!(cut instanceof BufferGeometry)) {
    throw new TypeError("no work lies in this world");
  }

  const corners = Array.from(
    { length: cut.getAttribute("position").count },
    (_, at) =>
      new Vector3().fromBufferAttribute(cut.getAttribute("position"), at)
  );

  const { max } = new Box3().setFromPoints(corners);

  return { deep: max.z, high: max.y, wide: max.x };
};

const cornersIn = (run: Run) => {
  const { deep, high, wide } = sizeIn(run);

  return ENDS.flatMap((side) =>
    ENDS.flatMap((front) =>
      [0, high].map((up) => [side * wide, up, front * deep] satisfies Vec3)
    )
  );
};

const topsIn = (run: Run) => {
  const { deep, high, wide } = sizeIn(run);

  return PARTS.flatMap((side) =>
    PARTS.map((front) => [side * wide, high, front * deep] satisfies Vec3)
  );
};

const spansIn = (run: Run, wide: number) => {
  const corners = cornersIn(run).map((corner) =>
    placesOf(run, "parcels", corner).map(
      (at) => ((at.project(run.camera).x + 1) / 2) * wide
    )
  );

  return Array.from({ length: COUNT }, (_, at) => {
    const own = corners.map((each) => each[at] ?? Number.NaN);

    return { from: Math.min(...own), to: Math.max(...own) };
  }).toSorted((one, other) => one.from - other.from);
};

const mean = (all: readonly number[]) =>
  all.reduce((sum, each) => sum + each, 0) / all.length;

const contrasts = (run: Run, isNight: boolean) => {
  const seenAt = eyesOn(run, isNight);
  const tops = topsIn(run).map((top) => placesOf(run, "parcels", top));

  return Array.from({ length: COUNT }, (_, at) => {
    const pairs = tops.flatMap((points) => {
      const point = points[at];
      const seen = point === undefined ? [] : seenAt(point);
      const [first] = seen;
      const below = seen.find(({ name }) => name !== "parcels");

      return first?.name === "parcels" && below !== undefined
        ? [[first.light, below.light] as const]
        : [];
    });

    const own = mean(pairs.map(([light]) => light));
    const under = mean(pairs.map(([, light]) => light));

    return (Math.max(own, under) + 0.05) / (Math.min(own, under) + 0.05);
  });
};

describe.each(SKINS)("three pull requests in %s", (_, skin) => {
  test.each([
    [762, 764],
    [342, 530],
  ])("lie apart in a view of %d by %d", (wide, high) => {
    const run = runOf(skin, REQUESTS, { isStill: true, view: [wide, high] });
    const spans = spansIn(run, wide);

    const gaps = spans
      .slice(1)
      .map(({ from }, at) => from - (spans[at]?.to ?? Number.NaN));

    run.close();

    expect(gaps).toHaveLength(COUNT - 1);
    expect(Math.min(...gaps)).toBeGreaterThan(APART);
  });
});

test.each([
  ["by day", false],
  ["by night", true],
] as const)(
  "a pull request stands out from the lit table of the headquarters %s",
  (_, isNight) => {
    const run = runOf(house, REQUESTS, { isStill: true, view: [762, 764] });
    const least = Math.min(...contrasts(run, isNight));

    run.close();

    expect(least).toBeGreaterThan(STANDS_OUT);
  }
);
