import { afterEach, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Run } from "@/world/engine/run";
import type { Skin } from "@/world/engine/types";
import { sceneOf, walksOf } from "@/world/scene";
import type { Facts } from "@/world/scene";
import type { Town } from "@/world/town/plan";

import { factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { placesOf, runOf, STEP } from "./support/runs";
import { atWork, thread } from "./support/work";
import { SKINS } from "./support/worlds";

graphicsCard();

const SETTLES = 40;
const BLINK = 0.1;

const idsOf = (tag: string, count: number) =>
  Array.from({ length: count }, (_, at) => `${tag}${at}`);

const requests = (ids: readonly string[]) =>
  factsOf([
    atWork(
      "edge-1",
      ids.map((id, number) =>
        thread(id, { pullRequest: { number, state: "open" }, status: "idle" })
      )
    ),
  ] satisfies readonly Machine[]);

const tasks = (ids: readonly string[], folks = [thread("w")]) =>
  factsOf(
    [atWork("edge-1", folks)],
    ids.map((id) => taskOn("edge-1", id))
  );

const placesIn = (run: Run) =>
  new Set(
    placesOf(run, "parcels").map((at) =>
      at
        .toArray()
        .map((each) => each.toFixed(2))
        .join(" ")
    )
  ).size;

const CASES = SKINS.flatMap(([name, skin]) =>
  [3, 5, 8].flatMap((count) => [
    [count, "tasks", name, skin, tasks] as const,
    [count, "pull requests", name, skin, requests] as const,
  ])
);

afterEach(() => {
  document.body.replaceChildren();
});

const changing = (skin: Skin<Town>, first: Facts) => {
  const run = runOf(skin, first);
  let was = first;

  return {
    run,
    show: (now: Facts, lasts: number) => {
      run.show(sceneOf(now), { walks: walksOf(was.pieces, now.pieces) });
      was = now;

      for (let gone = 0; gone < lasts; gone += STEP) {
        run.step(STEP);
      }

      run.draw(STEP);
    },
  };
};

const restIn = (skin: Skin<Town>, facts: Facts) =>
  placesIn(runOf(skin, facts, { isStill: true }));

test.each(CASES)(
  "%d %s that come for as many others each have a place in %s",
  (count, _what, _name, skin, facts) => {
    const [first, next] = [idsOf("a", count), idsOf("b", count)];
    const { run, show } = changing(skin, facts(first));
    const mixed = facts([...first.slice(0, 1), ...next.slice(0, -1)]);

    show(facts(next), SETTLES);
    expect(placesIn(run)).toBe(restIn(skin, facts(next)));

    show(facts(first), BLINK);
    show(mixed, SETTLES);
    expect(placesIn(run)).toBe(restIn(skin, mixed));
  }
);

test.each(SKINS)(
  "tasks that come before others are fetched each have a place in %s",
  (_, skin) => {
    const [ids, more] = [idsOf("a", 8), idsOf("b", 6)];
    const { run, show } = changing(skin, tasks(ids));

    const after = tasks(
      [...ids.slice(6), ...more],
      ids.slice(0, 6).map((id) => thread(id, { title: `Task ${id}` }))
    );

    show(after, SETTLES);

    expect(placesIn(run)).toBe(restIn(skin, after));
  }
);
