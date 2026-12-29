import { afterEach, describe, expect, jest, test } from "bun:test";

import { SkinnedMesh, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import type { Choices } from "@/lib/factory-look";
import { openWorld } from "@/world/engine/open";
import type { OpenWorld } from "@/world/engine/open";
import { createRun } from "@/world/engine/run";
import type { Lit } from "@/world/engine/run";
import { nightMarket } from "@/world/market";
import { sceneOf, walksOf } from "@/world/scene";

import { errorsIn } from "./support/errors";
import { crowdOn, factsOf, taskOn } from "./support/facts";
import { BROKE, graphicsCard } from "./support/graphics-card";
import { atWork, thread } from "./support/work";
import { SKINS, TOWNS } from "./support/worlds";

const { cards, leftBehind, state } = graphicsCard();

const LIT: Lit = { isNight: true, isStill: false, pace: "lively" };
const COMES_BACK_MS = 8000;

const pageThat = (hidden: boolean) =>
  Object.assign(new EventTarget(), { hidden });

let close = () => {
  state.hasCard = true;
};

afterEach(() => {
  close();
  jest.useRealTimers();
  document.body.replaceChildren();
});

const sceneWith = (machines: number, agents: number) =>
  sceneOf(
    factsOf(crowdOn(machines, agents), [
      taskOn("edge-1", "1"),
      taskOn("edge-1", "2"),
    ])
  );

const START = { choices: OWN_CHOICES, lit: LIT, scene: sceneWith(4, 36) };

const SILENT = {
  onFail: () => {
    throw new Error("the world did not open");
  },
  onOver: () => {
    throw new Error("nobody points at the world");
  },
  onPick: () => {
    throw new Error("nobody picks in the world");
  },
  onReady: () => {
    throw new Error("the world is ready");
  },
};

const holderOf = () => {
  const holder = document.createElement("div");

  document.body.append(holder);

  return holder;
};

const openIn = async (
  { scene, ...as }: Partial<typeof START> = {},
  skin: (typeof SKINS)[number][1] = nightMarket
) => {
  const holder = holderOf();
  const page = pageThat(false);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const said: string[] = [];

  const world = openWorld(
    skin,
    holder,
    { ...START, ...as, scene: scene ?? START.scene },
    {
      ...SILENT,
      onFail: () => {
        said.push("failed");
        resolve(false);
      },
      onReady: () => {
        resolve(true);
      },
    },
    page
  );

  const putAway = (hidden: boolean) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event("visibilitychange"));
  };

  close = () => {
    world.close();
    state.hasCard = true;
  };

  expect(await promise).toBe(true);

  return { holder, putAway, said, world };
};

const keptNow = () => cards.at(-1)?.kept() ?? [];

const turn = async () => {
  const { promise, resolve } = Promise.withResolvers<number>();

  requestAnimationFrame(resolve);
  await promise;
};

const turnsOf = async (world: OpenWorld) => {
  const before = world.meter().frames;

  world.light(LIT);
  await Array.fromAsync({ length: 6 }, turn);

  return world.meter().frames - before;
};

describe.each(TOWNS)("%s on a graphics card", (_, skin, choices) => {
  test.each([1, 4, 5, 6, 9, 12])(
    "draws 36 agents on %d machines in at most 60 calls and 150,000 triangles",
    async (machines) => {
      const scene = sceneWith(machines, 36);
      const { world } = await openIn({ choices, scene }, skin);
      const { calls, triangles } = world.meter();

      expect(calls).toBeGreaterThan(10);
      expect(calls).toBeLessThanOrEqual(60);
      expect(triangles).toBeGreaterThan(20_000);
      expect(triangles).toBeLessThanOrEqual(150_000);
    }
  );

  test("draws 200 agents in no more calls", async () => {
    const scene = sceneWith(8, 200);
    const { world } = await openIn({ choices, scene }, skin);

    expect(world.meter().calls).toBeLessThanOrEqual(60);
  });
});

describe.each(SKINS)("%s on a graphics card that is shared", (_, skin) => {
  test("gives all it took back each time the page is left", async () => {
    const empty = leftBehind();

    const taken = await Array.fromAsync({ length: 12 }, async () => {
      const { holder, world } = await openIn({ scene: sceneWith(2, 8) }, skin);
      const most = keptNow().length;

      world.close();

      return [holder.childElementCount, most > empty.length, ...keptNow()];
    });

    expect(taken).toEqual(taken.map(() => [0, true, ...empty]));
  });

  test("lets go of the card itself, and takes no more of it if that comes back", async () => {
    const { world } = await openIn({ scene: sceneWith(2, 8) }, skin);
    const card = cards.at(-1);

    expect(card?.isLost()).toBe(false);
    world.close();
    expect(card?.isLost()).toBe(true);

    const kept = keptNow();

    card?.comesBack();
    expect(keptNow()).toEqual(kept);
  });

  test("says so and reports why when it breaks before its first picture", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();

    const errors = await errorsIn(async () => {
      const world = openWorld(skin, holderOf(), START, {
        ...SILENT,
        onFail: resolve,
      });

      cards.at(-1)?.breaks();
      await promise;
      world.close();
    });

    expect(errors).toEqual([new Error(BROKE)]);
  });

  test("keeps no more as machines and agents come and go", async () => {
    const [small, large] = [sceneWith(2, 12), sceneWith(3, 30)];
    const { world } = await openIn({ scene: small }, skin);

    const kept = await Array.fromAsync({ length: 4 }, async () => {
      await world.show(large, "cut");
      await turnsOf(world);
      await world.show(small, "cut");
      await turnsOf(world);

      return keptNow();
    });

    expect(kept).toEqual(kept.map(() => kept[0] ?? []));
  });
});

describe("a world on a graphics card", () => {
  test("draws no frame in a tab that is in the back, and goes on when it is in front again", async () => {
    const { putAway, world } = await openIn();

    expect(await turnsOf(world)).toBeGreaterThan(0);
    putAway(true);
    expect(await turnsOf(world)).toBe(0);
    putAway(false);
    expect(await turnsOf(world)).toBeGreaterThan(0);
  });

  test("asks for no frame by itself where a person wants it still", async () => {
    const { world } = await openIn();
    const asks = jest.spyOn(globalThis, "requestAnimationFrame");

    world.light({ ...LIT, isStill: true });
    await turn();
    await turn();
    asks.mockClear();
    await turn();
    await turn();
    expect(asks).toHaveBeenCalledTimes(2);
    asks.mockRestore();
  });

  test("goes on by itself when the graphics card comes back", async () => {
    const { said, world } = await openIn();
    const card = cards.at(-1);

    card?.lose();
    expect(await turnsOf(world)).toBe(0);
    card?.comesBack();
    expect(await turnsOf(world)).toBeGreaterThan(0);
    expect(said).toEqual([]);
  });

  test("says so when the graphics card does not come back", async () => {
    const { said } = await openIn();

    jest.useFakeTimers();
    cards.at(-1)?.lose();
    jest.advanceTimersByTime(COMES_BACK_MS - 1);
    expect(said).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(said).toEqual(["failed"]);
  });

  test("lets the page paint before it changes, and builds only the last of quick changes", async () => {
    const built: Choices[] = [];

    const { world } = await openIn(START, {
      ...nightMarket,
      open: (...as) => {
        const stage = nightMarket.open(...as);

        return {
          ...stage,
          dress: (choices) => {
            built.push(choices);
            stage.dress(choices);
          },
        };
      },
    });

    const signs = ["N", "Ni", "Nig"].map((sign) => ({ ...OWN_CHOICES, sign }));
    const drawn: number[] = [];

    requestAnimationFrame(() => {
      drawn.push(built.length);
    });
    await Promise.all(signs.map(world.dress));
    await turn();
    expect(drawn).toEqual([0]);
    expect(built).toEqual([{ ...OWN_CHOICES, sign: "Nig" }]);
  });

  test("does not open in a browser without graphics", () => {
    state.hasCard = false;

    expect(() => {
      openWorld(nightMarket, holderOf(), START, SILENT);
    }).toThrow();
  });
});

const FRAME = 1 / 30;

const nobody = () => {
  throw new Error("nobody points at the world");
};

const runOf = (
  skin: (typeof SKINS)[number][1],
  threads: Parameters<typeof atWork>[1],
  machines = 2
) => {
  const run = createRun(skin, holderOf(), START, nobody);
  let facts = factsOf([]);

  const factsWith = (own: typeof threads, count: number) =>
    factsOf([
      atWork("edge-1", own),
      ...Array.from({ length: count - 1 }, (_, at) =>
        atWork(`edge-${at + 2}`, [])
      ),
    ]);

  const report = (own: typeof threads, count = machines) => {
    const was = facts;

    facts = factsWith(own, count);

    return { change: { walks: walksOf(was.pieces, facts.pieces) } };
  };

  report(threads);
  run.resize(1000, 760);
  run.open(sceneOf(facts), OWN_CHOICES);

  const { camera } = run;

  const stand = () => camera.matrixWorld.toArray();

  const rest = () => {
    let furthest = 0;

    for (let spent = 0; spent < 20; spent += FRAME) {
      const before = camera.position.clone();

      run.step(FRAME);
      run.draw(FRAME);
      furthest = Math.max(furthest, camera.position.distanceTo(before));
    }

    return furthest;
  };

  rest();

  return {
    rest,
    run,
    stand,
    show: (own: typeof threads, count?: number) => {
      const { change } = report(own, count);

      run.show(sceneOf(facts), change);
    },
  };
};

describe.each(SKINS)("the camera in %s", (_, skin) => {
  const DONE = thread("1", {
    pullRequest: { number: 7, state: "open" },
    status: "idle",
  });

  test("stays while agents come, go and change, and work is carried to the scale", () => {
    const { rest, show, stand } = runOf(skin, [thread("1")]);
    const before = stand();

    show([DONE, thread("2", { status: "waiting" })]);
    expect(rest()).toBe(0);
    show([thread("2", { status: "failed" })]);
    expect(rest()).toBe(0);
    expect(stand()).toEqual(before);
  });

  test("goes back without a jump until all is in view, once more machines came than it shows", () => {
    const { rest, run, show } = runOf(skin, [thread("1")]);
    const before = run.camera.position.clone();

    show([thread("1")], 12);

    const furthest = rest();
    const way = run.camera.position.distanceTo(before);

    expect(way).toBeGreaterThan(5);
    expect(furthest / way).toBeLessThan(0.12);

    const { hull } = skin.plan(sceneWith(12, 1), 1.3, null);

    const out = hull.filter((point) => {
      const { x, y } = new Vector3(...point).project(run.camera);

      return Math.max(Math.abs(x), Math.abs(y)) > 1;
    });

    expect(out).toEqual([]);
  });

  test("goes to what a person picked and back to the very place it was at", () => {
    const { rest, run, stand } = runOf(skin, [thread("1")]);
    const before = stand();

    run.look({ id: "machine:edge-1", kind: "place" });
    expect(rest()).toBeGreaterThan(0);
    expect(stand()).not.toEqual(before);
    run.look(null);
    rest();
    expect(stand()).toEqual(before);
  });

  test("follows a hand that turns the world, and swings back when it lets go", () => {
    const { rest, run, stand } = runOf(skin, [thread("1")]);
    const before = stand();

    run.drag(120, 0);
    rest();
    expect(stand()).not.toEqual(before);
    run.letGo();
    rest();
    expect(stand()).toEqual(before);
  });
});

const BESIDE = new Set(["glass", "ride"]);

const isSolid = (each: unknown): each is SkinnedMesh =>
  each instanceof SkinnedMesh && !BESIDE.has(each.name);

const solidIn = ({ root }: ReturnType<typeof createRun>) => {
  const solids: string[] = [];

  root.traverse((each) => {
    if (isSolid(each)) {
      solids.push(each.geometry.uuid);
    }
  });

  return solids;
};

const CHANGES = [
  ["a tone", { tone: "neon" }],
  ["a word on the sign", { sign: "Night shift" }],
  ["another pet", { pet: "none" }],
  ["a colour", { paint: { "edge-1": "violet" } }],
] as const satisfies readonly (readonly [string, Partial<Choices>])[];

describe.each(SKINS)("what a person changes in %s", (_, skin) => {
  test("is built again, with the camera where it was", () => {
    const { rest, run, stand } = runOf(skin, [thread("1")]);
    const before = stand();

    for (const [, change] of CHANGES) {
      const built = solidIn(run);

      run.dress({ ...OWN_CHOICES, ...change });
      expect(solidIn(run)).not.toEqual(built);
      expect(rest()).toBe(0);
    }

    expect(stand()).toEqual(before);
  });

  test("leaves all that stands alone where only a character is another", () => {
    const { rest, run } = runOf(skin, [thread("1")]);
    const built = solidIn(run);
    run.dress({ ...OWN_CHOICES, cast: { claude: "durian", herdr: "gift" } });
    rest();
    expect(built).toHaveLength(1);
    expect(solidIn(run)).toEqual(built);
  });
});
