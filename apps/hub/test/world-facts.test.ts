import { describe, expect, test } from "bun:test";

import type { Piece } from "@/lib/factory";
import { floorOf } from "@/lib/floor";
import { createCast } from "@/world/engine/cast";
import { STEPS, createWatch } from "@/world/engine/watch";
import type { Step } from "@/world/engine/watch";
import { sceneOf, walksOf } from "@/world/scene";
import type { Facts } from "@/world/scene";
import { linesOf } from "@/world/town/pen";

import { seeded } from "../../../packages/cli/test/search/search";
import { otherAccounts } from "../dev/t3-work";
import { crowdOn, factsOf, taskOn } from "./support/facts";
import { atWork, fleetAtWork, other, READ_AT, thread } from "./support/work";
import { SKINS } from "./support/worlds";

const SEEDS = Array.from({ length: 60 }, (_, seed) => seed + 1);
const FRAME = 1 / 30;

type Skin = (typeof SKINS)[number][1];

const worldOf = (skin: Skin, facts: Facts) => {
  const scene = sceneOf(facts);
  const layout = skin.plan(scene, 1.3, null);
  const cast = createCast(skin.ride);

  cast.show(scene, layout, "cut");

  return { cast, layout, scene };
};

const drawnFlat = ({ hasBoard, machines, pieces }: Facts) => {
  const { spots } = floorOf({
    hasBoard,
    before: null,
    machines: machines.map(({ name }) => name),
    pieces: pieces.map((piece) => ({
      app: piece.kind === "agent" ? piece.agent.host : null,
      at: piece.at,
      key: piece.key,
      machine: piece.machine,
      rank: 0,
    })),
    width: 760,
  });

  const byKey = new Map(pieces.map((piece) => [piece.key, piece]));

  return spots.flatMap(({ key, place }) => {
    const piece = byKey.get(key);

    return piece === undefined ? [] : [{ piece, place }];
  });
};

const nearestOf = (
  { layout }: ReturnType<typeof worldOf>,
  [x, z]: readonly [number, number]
) =>
  [...layout.seats]
    .flatMap(([name, { bench, front, rest }]) =>
      [...bench, ...front, ...rest].map((seat) => ({
        far: Math.hypot(seat.x - x, seat.z - z),
        name,
      }))
    )
    .toSorted((near, far) => near.far - far.far)[0]?.name;

const missingIn = (skin: Skin, facts: Facts) => {
  const world = worldOf(skin, facts);
  const actors = new Map(world.cast.actors().map((each) => [each.key, each]));

  const work = new Map(
    [...world.cast.lying(), ...world.cast.gone()].map(({ parcel }) => [
      parcel.key,
      parcel.at,
    ])
  );

  const isTold = ({ piece, place }: { piece: Piece; place: string }) => {
    const actor = actors.get(piece.key);

    if (piece.at !== "agent" && work.get(piece.key) !== place) {
      return false;
    }

    return (
      piece.kind === "task" ||
      (actor?.folk.status === piece.status &&
        actor.folk.machine === piece.machine &&
        nearestOf(world, [actor.x, actor.z]) === piece.machine)
    );
  };

  return drawnFlat(facts).filter((each) => !isTold(each));
};

describe.each(SKINS)("what %s tells", (_, skin) => {
  test("is every piece the plan shows, on the same machine or at the same station and in the same state", () => {
    let shown = 0;

    for (const seed of SEEDS) {
      const machines = fleetAtWork(seeded(seed));

      const facts = factsOf(
        machines,
        seed % 3 === 0 ? [taskOn("edge-1", "1"), taskOn("edge-1", "2")] : []
      );

      shown += drawnFlat(facts).length;
      expect([seed, missingIn(skin, facts)]).toEqual([seed, []]);
    }

    expect(shown).toBeGreaterThan(500);
  });

  test("is every agent the page knows, though the plan has no place for more of them", () => {
    const facts = factsOf(crowdOn(3, 200));
    const { cast } = worldOf(skin, facts);

    expect(drawnFlat(facts).length).toBeLessThan(facts.pieces.length);
    expect(cast.actors()).toHaveLength(200);
    expect(new Set(cast.actors().map(({ key }) => key))).toEqual(
      new Set(facts.pieces.map(({ key }) => key))
    );
  });
});

describe("what a world is told", () => {
  test("is which machine is off, which says nothing of its agents, and what each account has left", () => {
    const { rooms } = sceneOf(
      factsOf([
        ...crowdOn(1, 1),
        atWork("edge-2", [], [], { state: "offline" }),
        atWork("edge-3", [], [], {
          t3Work: { counts: {}, more: 0, threads: [], unread: "schema" },
        }),
      ])
    );

    expect(rooms.map(({ kind }) => kind)).toEqual(["open", "off", "quiet"]);
    expect(rooms[0]?.accounts.length).toBeGreaterThan(0);
  });

  test("is an account on the stall of each machine it is signed in on", () => {
    const [first] = otherAccounts(Date.parse(READ_AT));

    expect(first).toBeDefined();

    const accounts = first === undefined ? [] : [{ ...first, sameAs: 1 }];

    const facts = factsOf([
      atWork("edge-1", [], [], { accounts }),
      atWork("edge-2", [], [], { accounts }),
      atWork("edge-3", []),
    ]);

    expect(facts.accounts).toHaveLength(1);
    expect(sceneOf(facts).rooms.map((room) => room.accounts.length)).toEqual([
      1, 1, 0,
    ]);
  });

  test("is a walk for who comes and for whose work moves on, and none when more change than an eye follows", () => {
    const before = [thread("1"), thread("2")];

    const now = [
      thread("1", {
        pullRequest: { number: 7, state: "open" },
        status: "idle",
      }),
      thread("2", { status: "waiting" }),
    ];

    const walks = walksOf(
      factsOf([atWork("edge-1", before)]).pieces,
      factsOf([atWork("edge-1", now, [other("a")])]).pieces
    );

    expect(new Set([...walks].map((key) => key.split("\n").at(-1)))).toEqual(
      new Set(["1", "a"])
    );
    expect(walksOf([], factsOf(crowdOn(1, 9)).pieces).size).toBe(0);
  });
});

describe.each(SKINS)(
  "the walk in %s of somebody whose work is done",
  (_, skin) => {
    test("goes to the scale with the work, leaves it there, and comes back to the stall", () => {
      const cast = createCast(skin.ride);
      const start = factsOf([atWork("edge-1", [thread("1")])]);

      const done = factsOf([
        atWork("edge-1", [
          thread("1", {
            pullRequest: { number: 7, state: "open" },
            status: "idle",
          }),
        ]),
      ]);

      const layout = skin.plan(sceneOf(start), 1.3, null);
      const next = skin.plan(sceneOf(done), 1.3, layout);

      cast.show(sceneOf(start), layout, "cut");
      cast.show(sceneOf(done), next, {
        walks: walksOf(start.pieces, done.pieces),
      });

      const seen = new Set<string>();

      for (let spent = 0; spent < 30 && cast.isBusy(); spent += FRAME) {
        cast.step(FRAME);

        const [actor] = cast.actors();

        seen.add(
          `${actor?.carry === null ? "empty hands" : "work in hand"}, ${cast.lying().length} on the scale`
        );
      }

      expect([...seen]).toEqual([
        "work in hand, 0 on the scale",
        "empty hands, 1 on the scale",
      ]);
      expect(cast.isBusy()).toBe(false);
    });
  }
);

const stepsAfter = (all: readonly number[]) => {
  const steps: Step[] = [];

  const watch = createWatch((step) => {
    steps.push(step);
  });

  for (const ms of all) {
    watch.frame(ms);
  }

  return steps;
};

const frames = (count: number, ms: number) =>
  Array.from({ length: count }, () => ms);

describe("a page that watches its own frames", () => {
  test("goes down one step for each three seconds that are half slow, and never up again", () => {
    expect(stepsAfter(frames(300, 16))).toEqual([]);
    expect(stepsAfter(frames(61, 50))).toEqual(["no shadows"]);
    expect(stepsAfter([...frames(61, 50), ...frames(1000, 16)])).toEqual([
      "no shadows",
    ]);
    expect(stepsAfter(frames(1000, 50))).toEqual(STEPS.slice(1));
  });

  test("takes a tab that slept for no slow frame", () => {
    expect(stepsAfter([...frames(40, 50), 60_000, ...frames(40, 50)])).toEqual(
      []
    );
  });
});

describe("a name on the sign of a stall", () => {
  test("is in one line, or in two that lose no letter where it is long", () => {
    const names = [
      "edge-1",
      "build-runner-with-a-long-name-04",
      "เครื่องทดสอบระบบหลังบ้านของทีม",
      "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    ];

    expect(names.map((name) => linesOf(name).length)).toEqual([1, 2, 2, 2]);
    expect(names.map((name) => linesOf(name).join(""))).toEqual(names);
    expect(
      names.flatMap(linesOf).filter((line) => /^\p{M}/u.test(line))
    ).toEqual([]);
  });
});
