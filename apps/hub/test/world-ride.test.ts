import { afterEach, describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Run } from "@/world/engine/run";
import { sceneOf, walksOf } from "@/world/scene";

import { factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { placesOf, rideIn, runOf, STEP } from "./support/runs";
import { atWork, thread } from "./support/work";
import { SKINS } from "./support/worlds";

graphicsCard();

const LONGEST = 40;
const RIDES = 34;
const FASTEST = 30;
const FLIES = 1.6;
const AWAY = 1;
const NEAR = 1.6;

const OPEN = { number: 7, state: "open" } as const;
const MERGED = { number: 7, state: "merged" } as const;

const other = atWork("edge-2", [
  thread("c", { pullRequest: OPEN, status: "idle" }),
  thread("d", { status: "running" }),
]);

const own = (
  first: typeof MERGED | typeof OPEN,
  name = "edge-1",
  others: Parameters<typeof atWork>[1] = []
) =>
  atWork(name, [
    thread("a", { pullRequest: first, status: "idle" }),
    thread("b", { pullRequest: OPEN, status: "idle" }),
    ...others,
  ]);

const before = [own(OPEN), other];
const merged = [own(MERGED), other];

const CHANGES = [
  ["is open again", before],
  [
    "goes with its agent",
    [
      atWork("edge-1", [thread("b", { pullRequest: OPEN, status: "idle" })]),
      other,
    ],
  ],
  ["goes with its machine", [other]],
  ["is on a machine of another name", [own(MERGED, "edge-9"), other]],
  [
    "is one of more machines",
    [...merged, atWork("edge-3", [thread("e", { status: "running" })])],
  ],
] as const satisfies readonly (readonly [string, readonly Machine[]])[];

afterEach(() => {
  document.body.replaceChildren();
});

const go = (run: Run, seconds: number) => {
  for (let frame = 0; frame < Math.round(seconds / STEP); frame += 1) {
    run.step(STEP);
    run.draw(STEP);
  }
};

const show = (run: Run, was: readonly Machine[], now: readonly Machine[]) => {
  const [had, has] = [factsOf(was), factsOf(now)];

  run.show(sceneOf(has), { walks: walksOf(had.pieces, has.pieces) });
};

const takenOff = (run: Run) => {
  const { at } = rideIn(run);
  const home = at();
  let gone = 0;

  show(run, before, merged);

  while (at().distanceTo(home) < 0.1 && gone < LONGEST) {
    go(run, STEP);
    gone += STEP;
  }
};

const countsIn = (run: Run) => ({
  parcels: placesOf(run, "parcels").length,
  slips: placesOf(run, "slips").length,
});

describe.each(SKINS)("while merged work is on its way in %s", (_, skin) => {
  test.each(CHANGES)("the ride goes on when that %s", (_change, after) => {
    const run = runOf(skin, factsOf(before));
    const { at, ride } = rideIn(run);
    const home = at();

    takenOff(run);
    go(run, FLIES);

    let last = at();
    show(run, merged, after);
    go(run, STEP);

    let most = at().distanceTo(last);
    const left = at().distanceTo(home);

    last = at();

    for (let gone = 0; gone < RIDES; gone += STEP) {
      const wasVisible = ride.visible;

      go(run, STEP);

      if (wasVisible && ride.visible) {
        most = Math.max(most, at().distanceTo(last));
      }

      last = at();
    }

    const rests = runOf(skin, factsOf(after), { isStill: true });

    expect(left).toBeGreaterThan(AWAY);
    expect(most).toBeLessThan(FASTEST * STEP);
    expect(ride.visible).toBe(true);
    expect(countsIn(run)).toEqual(countsIn(rests));
  });

  test("nothing leaves for work that is open again before it goes", () => {
    const run = runOf(skin, factsOf(before));
    const { at } = rideIn(run);
    const home = at();

    const isLoaded = () =>
      placesOf(run, "parcels").some((each) => each.distanceTo(home) < NEAR);

    let far = 0;

    show(run, before, merged);

    for (let gone = 0; !isLoaded() && gone < LONGEST; gone += STEP) {
      go(run, STEP);
    }

    expect(isLoaded()).toBe(true);
    show(run, merged, before);

    for (let gone = 0; gone < RIDES; gone += STEP) {
      go(run, STEP);
      far = Math.max(far, at().distanceTo(home));
    }

    expect(far).toBeLessThan(0.01);
    expect(isLoaded()).toBe(false);
  });

  test("it is where it rests once a person asks for less motion", () => {
    const run = runOf(skin, factsOf(before));
    const { at, ride } = rideIn(run);
    const home = at();

    takenOff(run);
    go(run, FLIES);
    run.light({ isNight: true, isStill: true, pace: "lively" });
    run.draw(0);

    expect(ride.visible).toBe(true);
    expect(at().distanceTo(home)).toBeLessThan(0.01);
    expect(countsIn(run)).toEqual(
      countsIn(runOf(skin, factsOf(merged), { isStill: true }))
    );
  });
});
