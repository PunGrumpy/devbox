import { afterEach, describe, expect, test } from "bun:test";

import { createCast } from "@/world/engine/cast";
import type { Run } from "@/world/engine/run";
import type { Actor, Folk, Layout, Pose } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";
import type { Facts } from "@/world/scene";
import type { Lot } from "@/world/town/plan";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { runOf } from "./support/runs";
import { atWork, thread } from "./support/work";
import { SKINS } from "./support/worlds";

graphicsCard();

const MACHINES = 5;
const CROWD = factsOf(crowdOn(MACHINES, 200));
const EVERYBODY = sceneOf(CROWD).folks;
const COPIED = 1 / 20;
const LONG = 20;
const NEAR = 0.3;
const NOBODY = { walks: new Set<string>() };

type Skin = (typeof SKINS)[number][1];

afterEach(() => {
  document.body.replaceChildren();
});

const castOf = (skin: Skin, facts: Facts) => {
  const cast = createCast(skin.ride);
  const scene = sceneOf(facts);

  cast.show(scene, skin.plan(scene, 1.3, null), "cut");

  return cast;
};

const needsYou = ({ status }: Folk) =>
  status === "blocked" || status === "failed";

const signsOf = (actors: readonly Actor[]) =>
  actors.flatMap(({ asks, folk: { machine } }) =>
    asks > 0 ? [`${machine}: ${asks}`] : []
  );

const waiting = (count: number) =>
  Array.from({ length: count }, (_, at) =>
    thread(`waits${at}`, { status: "waiting" })
  );

const VIEW = [762, 764] as const;
const GRID = 9;

const seenIn = (run: Run) => {
  const [wide, high] = VIEW;

  run.draw(0);

  return new Set(
    Array.from({ length: Math.floor((wide * high) / GRID ** 2) }, (_, at) => {
      const columns = Math.floor(wide / GRID);

      return run.under((at % columns) * GRID, Math.floor(at / columns) * GRID);
    }).flatMap((target) => (target?.kind === "folk" ? [target.key] : []))
  );
};

const lookApart = (one: number, other: number) => {
  const off = Math.abs(one - other);

  return Math.min(off, 1 - off);
};

const namesOn = (
  { d, w, x, z }: Pick<Lot, "d" | "w" | "x" | "z">,
  seats: Layout["seats"]
) => {
  const isOn = (seat: Pose) =>
    Math.abs(seat.x - x - w / 2) < w / 2 + NEAR &&
    Math.abs(seat.z - z - d / 2) < d / 2 + NEAR;

  return [...seats].flatMap(([name, { bench, front }]) =>
    [...bench, ...front].some(isOn) ? [name] : []
  );
};

describe.each(SKINS)("the few who are drawn in %s", (_, skin) => {
  test("have whoever the list picks among them, in the place of another", () => {
    const cast = castOf(skin, CROWD);
    const count = cast.actors().length;

    const lost = EVERYBODY.filter(({ key }) => {
      cast.want(new Set([key]), true);

      const drawn = new Set(cast.actors().map((actor) => actor.key));

      return !drawn.has(key) || drawn.size !== count;
    });

    expect(EVERYBODY).toHaveLength(200);
    expect(lost).toEqual([]);
  });

  test.each(["look", "mark"] as const)(
    "have whoever the page tells them to %s at among them",
    (way) => {
      const run = runOf(skin, CROWD, { isStill: true, view: VIEW });

      const drawn = new Set(
        castOf(skin, CROWD)
          .actors()
          .map(({ key }) => key)
      );

      const lost = EVERYBODY.filter(({ key }) => !drawn.has(key))
        .slice(0, 12)
        .filter(({ key }) => {
          if (way === "look") {
            run.look({ key, kind: "folk" });
          } else {
            run.mark(new Set([key]));
          }

          return !seenIn(run).has(key);
        });

      run.close();

      expect(lost).toEqual([]);
    }
  );

  test("hold up one sign for each machine that waits, with the number of all who do", () => {
    const { actors } = castOf(skin, CROWD);

    const numbers = Map.groupBy(
      EVERYBODY.filter(needsYou),
      ({ machine }) => machine
    )
      .entries()
      .map(([machine, all]) => `${machine}: ${all.length}`);

    expect(signsOf(actors()).toSorted()).toEqual([...numbers].toSorted());
    expect(signsOf(actors())).toHaveLength(MACHINES);
  });

  test("hold up that sign without a break while who waits first is served", () => {
    const cast = createCast(skin.ride);
    let layout: ReturnType<Skin["plan"]> | null = null;

    const seen = [3, 2, 1].map((count) => {
      const scene = sceneOf(
        factsOf([atWork("edge-1", waiting(count).slice(-count))])
      );

      layout = skin.plan(scene, 1.3, layout);
      cast.show(scene, layout, layout === null ? "cut" : NOBODY);

      const signs = signsOf(cast.actors());

      cast.step(LONG);

      return signs;
    });

    expect(seen).toEqual([["edge-1: 3"], ["edge-1: 2"], ["edge-1: 1"]]);
  });

  test("have ground of their own by their machine, that nobody of another is on", () => {
    const crossed = [1, 2, 5, 12].flatMap((count) => {
      const facts = factsOf(crowdOn(count, count * 12));
      const { lots, seats } = skin.plan(sceneOf(facts), 1.3, null);

      return lots
        .map((lot) => [count, lot.room.name, namesOn(lot, seats)] as const)
        .filter(([, name, on]) => on.length !== 1 || on[0] !== name);
    });

    expect(crossed).toEqual([]);
  });

  test("look unlike each other on one machine", () => {
    const copied = Map.groupBy(
      castOf(skin, CROWD).actors(),
      ({ folk: { app, machine } }) => `${machine} ${app}`
    )
      .entries()
      .flatMap(([name, own]) =>
        own.some((one, at) =>
          own
            .slice(at + 1)
            .some(({ seed }) => lookApart(one.seed, seed) < COPIED)
        )
          ? [name]
          : []
      );

    expect([...copied]).toEqual([]);
  });
});
