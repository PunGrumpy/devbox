import { describe, expect, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import type { CopyAsk } from "@/lib/copy-ask";
import { isCopying } from "@/lib/copying";
import type { CopyAsked, Copying } from "@/lib/copying";
import { asksFor, restartsBy } from "@/lib/setups-give";
import { createGiving } from "@/lib/setups-giving";
import type { SetupMachine } from "@/lib/setups-lists";
import { tell, withThings } from "@/lib/setups-takers";
import type { Giving } from "@/lib/setups-takers";
import { thingKey } from "@/lib/setups-view";
import { refsOf } from "@/lib/skills";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import {
  folderOf,
  item,
  keep,
  setupOf,
  thing,
} from "../../../packages/cli/test/support/setups";
import {
  isSameThing,
  missingOn,
  standingsOf,
} from "../../../packages/machine/src/setup";
import type { Setup, Thing } from "../../../packages/machine/src/setup";
import { edge, setUp } from "./support/copying";
import { fleetFor, NAMES, taken, thingsFor } from "./support/setups-fleet";

const GO = thing("tool", "go");
const REX = thing("app", "rex");
const CODEX = thing("agent", "codex");
const SKILL = thing("skill", "acme/skills@review");

const WORK = {
  ...thing("account", "claudeAgent:claudeAgent_work", "Work"),
  about: "#7c3aed",
};

describe("the requests that bring things", () => {
  test("name each by the list it goes in, and an account by its id there", () => {
    expect(asksFor([GO, REX, CODEX, SKILL, WORK], false)).toEqual([
      {
        accounts: [
          {
            color: "#7c3aed",
            driver: "claudeAgent",
            id: "claudeAgent_work",
            name: "Work",
          },
        ],
        agents: ["codex"],
        apps: ["rex"],
        restart: false,
        skills: [...refsOf(["acme/skills@review"])],
        tools: ["go"],
      },
    ]);
  });

  test("are none for what this page cannot copy", () => {
    expect(
      asksFor(
        [
          thing("tool", "npm:not-a-tool"),
          thing("skill", "not-a-ref"),
          thing("account", "cursor:cursor_1"),
          thing("account", "claudeAgent:claude"),
        ],
        false
      )
    ).toEqual([]);
  });

  test("say what restarts T3 Code where it runs, and nothing where it does not", () => {
    const { chosen } = edge();

    const without = edge({
      chosen: chosen === null ? null : { ...chosen, agents: [] },
      installed: { agents: [], tools: [] },
    });

    expect(restartsBy([CODEX, GO], without)).toEqual(["Codex"]);
    expect(restartsBy([CODEX, GO], edge())).toEqual([]);
    expect(restartsBy([CODEX], setUp("mini"))).toEqual([]);
  });
});

interface Has {
  readonly machines: readonly SetupMachine[];
  readonly setups: readonly Setup[] | null;
}

const queueOf = (has: Has) => {
  let now = has;
  const started: (CopyAsked<CopyAsk> & { readonly has: Has })[] = [];
  const copyings = new Map<string, Copying>();
  const listeners = new Set<() => void>();

  const say = (to: string, copying: Copying) => {
    copyings.set(to, copying);

    for (const listener of listeners) {
      listener();
    }
  };

  const { handOut } = createGiving({
    copying: {
      getCopyings: () => copyings,
      start: (asked) => {
        if (isCopying(copyings.get(asked.to))) {
          throw new Error("the machine is at a copy already");
        }

        started.push({ ...asked, has: now });
        say(asked.to, {
          hasMore: false,
          keys: new Set(asked.keys),
          phase: "asking",
        });
      },
      subscribe: (listener) => {
        listeners.add(listener);

        return () => {
          listeners.delete(listener);
        };
      },
    },
    machines: () => now.machines,
    setups: async () => {
      await Promise.resolve();

      return now.setups;
    },
  });

  return {
    handOut,
    started,
    becomes: (next: Partial<Has>) => {
      now = { ...now, ...next };
    },
    end: async (to: string, isWell: boolean) => {
      const keys = copyings.get(to)?.keys ?? new Set();

      say(
        to,
        isWell
          ? { keys, phase: "done", run: "1" }
          : { keys, phase: "stopped", run: "1", waits: false, why: null }
      );
      await settled();
    },
    getCopyings: () => copyings,
    listens: () => listeners.size,
    now: () => now,
    press: (
      machine: string,
      things: readonly Thing[],
      { restart = false, setup = now.setups?.[0] } = {}
    ) => {
      if (setup !== undefined) {
        handOut({ now: [{ machine, restart, things }] }, setup);
      }
    },
  };
};

const ALL = [GO, REX, CODEX, SKILL, WORK] as const;

const listing = (
  things: readonly Thing[],
  over: Partial<Setup> = {},
  machines: readonly string[] = ["mini", "laptop"]
) =>
  setupOf(
    machines,
    things.map((each) => ({ ...item(each.kind, each.id), ...each })),
    over
  );

const bare = (name: string, over: Partial<SetupMachine> = {}) =>
  setUp(name, { apps: ["t3"] }, over);

const FLEET = [bare("mini"), bare("laptop")] as const;

const EVERY = { machines: FLEET, setups: [listing(ALL)] } satisfies Has;

const sent = ({ started }: Pick<ReturnType<typeof queueOf>, "started">) =>
  started.map(({ keys, to }) => [to, keys] as const);

describe("what a person presses for", () => {
  test("goes at once, and what follows waits for the first to end and goes in one", async () => {
    const queue = queueOf(EVERY);

    queue.press("mini", [GO]);
    queue.press("mini", [REX, WORK]);
    queue.press("mini", [REX, SKILL], { restart: true });
    queue.press("laptop", [GO]);
    expect(sent(queue)).toEqual([
      ["mini", [thingKey(GO)]],
      ["laptop", [thingKey(GO)]],
    ]);

    await queue.end("mini", true);
    expect(queue.started[2]?.keys).toEqual([REX, WORK, SKILL].map(thingKey));
    expect(queue.started[2]?.asks.map(({ restart }) => restart)).toEqual([
      true,
    ]);

    await queue.end("mini", true);
    expect(queue.started).toHaveLength(3);
    expect(queue.listens()).toBe(0);
  });

  test("does not follow one that did not end well", async () => {
    const queue = queueOf(EVERY);

    queue.press("mini", [GO]);
    queue.press("mini", [REX]);
    await queue.end("mini", false);

    expect(queue.started).toHaveLength(1);
    expect(queue.listens()).toBe(0);
  });

  test.each([
    ["a machine that left the setup", { setups: [listing(ALL, {}, [])] }],
    ["a setup that the hub keeps no more", { setups: [] }],
    ["a hub that does not say what it keeps", { setups: null }],
    ["a machine that is not on the hub any more", { machines: [] }],
    [
      "a machine that is off by then",
      { machines: [bare("mini", { spoke: null, state: "offline" })] },
    ],
    [
      "a thing that was taken out of the setup",
      {
        setups: [
          setupOf(["mini"], [item("app", "rex", "out"), item("tool", "go")]),
        ],
      },
    ],
    [
      "a thing that was left out on the machine",
      { setups: [listing(ALL, { keeps: [keep("mini", REX, "not")] })] },
    ],
    [
      "a thing that the machine has by then",
      { machines: [setUp("mini", { apps: ["t3", "rex"] })] },
    ],
  ] satisfies readonly (readonly [string, Partial<Has>])[])(
    "sends nothing more that waited to %s",
    async (_, by) => {
      const queue = queueOf(EVERY);

      queue.press("mini", [GO]);
      queue.press("mini", [REX], { restart: true });
      queue.becomes(by);
      await queue.end("mini", true);

      expect(sent(queue)).toEqual([["mini", [thingKey(GO)]]]);
      expect(queue.listens()).toBe(0);
    }
  );

  test("sends no restart that only a thing it has by then needed", async () => {
    const queue = queueOf(EVERY);

    queue.press("mini", [GO]);
    queue.press("mini", [REX, SKILL], { restart: true });
    queue.becomes({ setups: [listing([GO, SKILL])] });
    await queue.end("mini", true);

    expect(queue.started[1]).toMatchObject({
      asks: [{ apps: [], restart: false }],
      keys: [thingKey(SKILL)],
    });
  });

  test("sends a skill that waited, while nobody can tell the folder by then", async () => {
    const queue = queueOf(EVERY);

    queue.press("mini", [GO]);
    queue.press("mini", [REX, SKILL]);
    queue.becomes({
      machines: [bare("mini", { folder: null, notTold: "coming" })],
    });
    await queue.end("mini", true);

    expect(sent(queue)[1]).toEqual(["mini", [thingKey(REX), thingKey(SKILL)]]);
  });

  test("sends no skill that waited, once another by its name is there", async () => {
    const queue = queueOf(EVERY);

    queue.press("mini", [GO]);
    queue.press("mini", [REX, SKILL]);
    queue.becomes({
      machines: [
        bare("mini", { folder: folderOf(["another-kit/skills@review"]) }),
      ],
    });
    await queue.end("mini", true);

    expect(sent(queue)[1]).toEqual(["mini", [thingKey(REX)]]);
  });

  test("sends no thing twice that the machine has not reported yet", async () => {
    const queue = queueOf(EVERY);

    queue.press("mini", [GO]);
    queue.press("mini", [GO, WORK]);
    await queue.end("mini", true);

    expect(sent(queue)).toEqual([
      ["mini", [thingKey(GO)]],
      ["mini", [thingKey(WORK)]],
    ]);
  });

  test.each(Array.from({ length: 60 }, (_, seed) => seed))(
    "reaches its machine once, in the order asked, with seed %d",
    async (seed) => {
      const random = seeded(seed);
      const queue = queueOf(EVERY);
      const asked = new Set<string>();

      const turn = async (left: number) => {
        if (random.int(3) === 0) {
          await queue.end("mini", true);
        } else {
          const what = random.pick(ALL);

          if (!asked.has(thingKey(what))) {
            asked.add(thingKey(what));
            queue.press("mini", [what]);
          }
        }

        if (left > 0) {
          await turn(left - 1);
        }
      };

      await turn(12);
      await queue.end("mini", true);
      await queue.end("mini", true);

      expect(queue.started.flatMap(({ keys }) => keys)).toEqual([...asked]);
    }
  );
});

const changed = (random: Random, { machines, setups }: Has) => {
  const [setup] = setups ?? [];
  const at = random.int(machines.length);
  const { name } = machines[at] ?? { name: "" };
  const [got] = thingsFor(random);

  if (setup === undefined || got === undefined) {
    return {};
  }

  return random.pick<() => Partial<Has>>([
    () => ({
      machines: machines.map((each, nth) =>
        nth === at ? taken(each, [got]) : each
      ),
    }),
    () => ({
      machines: machines.map((each, nth) =>
        nth === at
          ? {
              ...each,
              folder: null,
              notTold: each.state === "online" ? "off" : "reading",
              state: each.state === "online" ? "offline" : "online",
            }
          : each
      ),
    }),
    () => ({
      setups: [
        {
          ...setup,
          machines: setup.machines.some((each) => each.name === name)
            ? setup.machines.filter((each) => each.name !== name)
            : [...setup.machines, { at: "", by: "", name }],
        },
      ],
    }),
    () => ({ setups: [withThings(setup, [got])] }),
    () => ({
      setups: [
        {
          ...setup,
          things: setup.things.map((each) =>
            isSameThing(each, got) ? { ...each, state: "out" } : each
          ),
        },
      ],
    }),
    () => ({
      setups: [{ ...setup, keeps: [...setup.keeps, keep(name, got, "not")] }],
    }),
  ])();
};

const isListedFor = (
  { machines, setups }: Has,
  { keys, to }: Pick<CopyAsked<CopyAsk>, "keys" | "to">
) => {
  const [setup] = setups ?? [];

  const lacks = new Set(
    standingsOf(setup ?? listing([]), machines).flatMap((each) =>
      each.machine === to ? missingOn(each).map(thingKey) : []
    )
  );

  return (
    machines.some(({ name, state }) => name === to && state === "online") &&
    keys.every((key) => lacks.has(key))
  );
};

test.each(Array.from({ length: 150 }, (_, seed) => seed))(
  "nothing goes that no press said, or that is not for the machine as it goes, with seed %d",
  async (seed) => {
    const random = seeded(seed);
    const machines = fleetFor(random);
    const names = machines.map(({ name }) => name);
    const said: Giving[] = [];

    const queue = queueOf({
      machines,
      setups: [listing(thingsFor(random), {}, names)],
    });

    const press = () => {
      const { machines: shown, setups } = queue.now();
      const [setup] = setups ?? [];

      if (setup !== undefined) {
        const things = random.int(2) === 0 ? undefined : thingsFor(random);

        const told = tell(
          setup,
          shown,
          {
            things,
            goesOn: random.int(6) === 0,
            on: random.int(2) === 0 ? undefined : [random.pick(NAMES)],
          },
          queue.getCopyings()
        );

        if (random.int(2) === 0) {
          queue.becomes(changed(random, queue.now()));
        }

        said.push(...told.now);
        queue.handOut(told, queue.now().setups?.[0] ?? setup);
      }
    };

    const turn = async (left: number) => {
      const ending =
        random.int(2) === 0
          ? queue.end(random.pick(NAMES), random.int(5) > 0)
          : null;

      if (random.int(2) === 0) {
        queue.becomes(changed(random, queue.now()));
      }

      if (random.int(3) > 0) {
        press();
      }

      await ending;

      if (left > 0) {
        await turn(left - 1);
      }
    };

    await turn(14);

    const broken = queue.started.filter(({ asks, has, keys, to }) => {
      const own = said.filter(({ machine }) => machine === to);

      const things = new Set(
        own.flatMap((giving) => giving.things.map(thingKey))
      );

      return !(
        isListedFor(has, { keys, to }) &&
        keys.every((key) => things.has(key)) &&
        (own.some(({ restart }) => restart) ||
          asks.every(({ restart }) => !restart))
      );
    });

    expect(broken.map(({ keys, to }) => [to, keys])).toEqual([]);
  }
);
