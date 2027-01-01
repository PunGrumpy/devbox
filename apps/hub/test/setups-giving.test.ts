import { describe, expect, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { createCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import type { OpOutcome } from "@/lib/ops";
import { createGiving } from "@/lib/setups-giving";
import type { SetupMachine } from "@/lib/setups-lists";
import { restartsBy, tell, withThings } from "@/lib/setups-takers";
import type { Giving } from "@/lib/setups-takers";
import { thingKey } from "@/lib/setups-view";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import {
  folderOf,
  item,
  keep,
  setupOf,
  thing,
} from "../../../packages/cli/test/support/setups";
import { isSameThing, standingsOf } from "../../../packages/machine/src/setup";
import type {
  GiveAnswer,
  GiveAsked,
  Setup,
  Thing,
  ThingId,
} from "../../../packages/machine/src/setup";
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

describe("what restarts T3 Code", () => {
  test("is named where it runs, and nothing where it does not", () => {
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
  readonly setups: readonly Setup[];
}

type Press = Partial<Pick<Giving, "restart">> & {
  readonly later?: readonly Giving[];
};

type Answer = OpOutcome<GiveAnswer>;

const NOTHING_GIVEN = {
  refused: [],
  started: [],
  waits: [],
} satisfies GiveAnswer;

const given = (answer: Partial<GiveAnswer>) =>
  ({ ok: true, value: { ...NOTHING_GIVEN, ...answer } }) satisfies Answer;

const away = {
  message: "The hub is away.",
  ok: false,
  signedOut: false,
} satisfies Answer;

const startsAll = ({ machines }: Pick<GiveAsked, "machines">) =>
  given({
    started: machines.map((machine) => ({ machine, run: `run-${machine}` })),
  });

const pageOf = (has: Has, answer: (asked: GiveAsked) => Answer = startsAll) => {
  let now = has;
  const asked: (GiveAsked & { readonly has: Has })[] = [];

  const copying = createCopying<never>({
    copy: () => {
      throw new Error("the page asks no machine by itself");
    },
    onSignedOut: () => {
      throw new Error("nobody signed out");
    },
    read: async () => await Promise.withResolvers<never>().promise,
    refresh: () => {},
  });

  const { handOut } = createGiving({
    copying,
    give: async (_, sent) => {
      asked.push({ ...sent, has: now });
      await settled();

      return answer(sent);
    },
    machines: () => now.machines,
  });

  return {
    asked,
    copying,
    handOut,
    becomes: (next: Partial<Has>) => {
      now = { ...now, ...next };
    },
    now: () => now,
    phase: (to: string) => copying.getCopyings().get(to)?.phase ?? null,
    press: async (
      machine: string,
      things: readonly Thing[],
      { later = [], restart = false }: Press = {}
    ) => {
      const [setup = listing([])] = now.setups;

      await handOut(
        {
          now: [{ machine, restart, things }],
          waits: later.map((each) => ({ ...each, why: "off" as const })),
        },
        setup
      );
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

const sent = ({ asked }: Pick<ReturnType<typeof pageOf>, "asked">) =>
  asked.map(({ machines, restart, things }) => ({
    machines,
    restart,
    things: things.map(thingKey),
  }));

const waiting = (machine: string) =>
  given({ waits: [{ machine, wait: "w1" }] });

const keys = (...things: readonly Thing[]) => things.map(thingKey);

describe("what a person presses for", () => {
  test("goes to the hub at once, while an earlier one still runs there", async () => {
    const page = pageOf(EVERY, ({ machines: [machine = ""], things }) =>
      things.length === 1
        ? startsAll({ machines: [machine] })
        : waiting(machine)
    );

    await page.press("mini", [GO]);
    await page.press("mini", [REX, WORK]);

    expect(sent(page)).toEqual([
      { machines: ["mini"], restart: false, things: keys(GO) },
      { machines: ["mini"], restart: false, things: keys(REX, WORK) },
    ]);
    expect(page.copying.getCopyings().get("mini")).toMatchObject({
      keys: new Set(keys(GO)),
      phase: "going",
      run: "run-mini",
    });
  });

  test("goes in one request for the machines that get the same, and in another where T3 Code may restart", async () => {
    const page = pageOf({
      machines: [...FLEET, bare("desk"), bare("away")],
      setups: [listing(ALL, {}, ["mini", "laptop", "desk", "away"])],
    });

    const [setup = listing([])] = page.now().setups;

    await page.handOut(
      {
        now: [
          { machine: "mini", restart: false, things: [GO, REX] },
          { machine: "laptop", restart: false, things: [REX, GO] },
          { machine: "desk", restart: true, things: [GO, REX] },
        ],
        waits: [{ machine: "away", things: [GO], why: "off" }],
      },
      setup
    );

    expect(
      page.asked.map(({ machines, restart }) => [machines, restart])
    ).toEqual([
      [["mini", "laptop"], false],
      [["desk"], true],
      [["away"], false],
    ]);
  });

  test("names each thing by its kind and id, and no more", async () => {
    const page = pageOf(EVERY);

    await page.press("mini", [WORK]);

    expect(page.asked[0]?.things).toEqual([{ id: WORK.id, kind: WORK.kind }]);
  });

  test("never lets T3 Code restart on a machine that gets it later", async () => {
    const page = pageOf(EVERY);

    await page.press("mini", [CODEX], {
      later: [{ machine: "laptop", restart: true, things: [CODEX] }],
      restart: true,
    });

    expect(
      page.asked.map(({ machines, restart }) => [machines, restart])
    ).toEqual([
      [["mini"], true],
      [["laptop"], false],
    ]);
  });

  test.each<readonly [string, Copying["phase"] | null, Answer]>([
    [
      "goes on where the hub started it",
      "going",
      startsAll({ machines: ["mini"] }),
    ],
    ["stands in no copy where the hub keeps it", null, waiting("mini")],
    [
      "is let go of where the machine names no run",
      null,
      given({ started: [{ machine: "mini", run: null }] }),
    ],
    [
      "says why where the hub refuses the machine",
      "refused",
      given({
        refused: [{ machine: "MINI", why: "mini is not in this setup." }],
      }),
    ],
    ["says why where the hub refuses it all", "refused", away],
  ])("%s", async (_, phase, answer) => {
    const page = pageOf(EVERY, () => answer);

    await page.press("mini", [GO]);

    expect(page.phase("mini")).toBe(phase);
  });

  test("asks nothing of the hub where nothing is left of it", async () => {
    const page = pageOf({
      machines: [setUp("mini", { apps: ["t3", "rex"] })],
      setups: [listing(ALL)],
    });

    await page.press("mini", [REX]);

    expect(page.asked).toEqual([]);
    expect(page.phase("mini")).toBeNull();
  });

  test.each<readonly [string, Partial<Has>]>([
    ["a machine that left the setup", { setups: [listing(ALL, {}, [])] }],
    ["a machine that is not on the hub any more", { machines: [] }],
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
  ])("never asks for %s", async (_, by) => {
    const page = pageOf({ ...EVERY, ...by });

    await page.press("mini", [REX], { restart: true });

    expect(page.asked).toEqual([]);
  });

  test("asks for no restart that only a thing it has by then needed", async () => {
    const page = pageOf({ ...EVERY, setups: [listing([GO, SKILL])] });

    await page.press("mini", [REX, SKILL], { restart: true });

    expect(sent(page)).toEqual([
      { machines: ["mini"], restart: false, things: keys(SKILL) },
    ]);
  });

  test("asks for a skill while nobody can tell the folder, and for none whose name is taken", async () => {
    const page = pageOf({
      ...EVERY,
      machines: [
        bare("mini", { folder: null, notTold: "coming" }),
        bare("laptop", { folder: folderOf(["another-kit/skills@review"]) }),
      ],
    });

    await page.press("mini", [REX, SKILL]);
    await page.press("laptop", [REX, SKILL]);

    expect(sent(page).map(({ things }) => things)).toEqual([
      keys(REX, SKILL),
      keys(REX),
    ]);
  });
});

const changed = (random: Random, { machines, setups }: Has) => {
  const [setup] = setups;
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

const NOT_FOR: ReadonlySet<string> = new Set([
  "has",
  "sign-in",
  "only-here",
  "not-here",
  "cannot",
  "found",
]);

const wasFor = (
  { machines, setups: [setup = listing([])] }: Has,
  to: string,
  things: readonly ThingId[]
) => {
  const own = standingsOf(setup, machines).find((each) => each.machine === to);

  return (
    setup.machines.some(({ name }) => name === to) &&
    things.every((asked) => {
      const standing = own?.standings.find((each) =>
        isSameThing(each.thing, asked)
      );

      return (
        standing !== undefined && !NOT_FOR.has(standing.stand?.answer ?? "")
      );
    })
  );
};

const isSaidBy = (
  said: readonly Giving[],
  name: string,
  { restart, things }: Pick<GiveAsked, "restart" | "things">
) =>
  said.some(
    (giving) =>
      giving.machine === name &&
      (giving.restart || !restart) &&
      things.every((asked) =>
        giving.things.some((each) => isSameThing(each, asked))
      )
  );

test.each(Array.from({ length: 300 }, (_, seed) => seed))(
  "nothing goes to the hub that no press said, or that is not for the machine as it goes, with seed %d",
  async (seed) => {
    const random = seeded(seed);
    const machines = fleetFor(random);
    const names = machines.map(({ name }) => name);
    const said: Giving[] = [];

    const page = pageOf(
      { machines, setups: [listing(thingsFor(random), {}, names)] },
      (asked) =>
        random.pick([startsAll(asked), away, ...asked.machines.map(waiting)])
    );

    const press = async () => {
      const { machines: shown, setups } = page.now();
      const [setup = listing([])] = setups;

      const told = tell(
        setup,
        shown,
        {
          things: random.int(2) === 0 ? undefined : thingsFor(random),
          goesOn: random.int(6) === 0,
          on: random.int(2) === 0 ? undefined : [random.pick(NAMES)],
        },
        page.copying.getCopyings()
      );

      if (random.int(2) === 0) {
        page.becomes(changed(random, page.now()));
      }

      said.push(
        ...told.now,
        ...told.waits.map((each) => ({ ...each, restart: false }))
      );
      await page.handOut(told, page.now().setups[0] ?? setup);
    };

    const turn = async (left: number) => {
      if (random.int(2) === 0) {
        page.becomes(changed(random, page.now()));
      }

      await press();

      if (left > 0) {
        await turn(left - 1);
      }
    };

    await turn(8);

    const broken = page.asked.flatMap(({ has, machines: to, ...asked }) =>
      to
        .filter(
          (name) =>
            !(isSaidBy(said, name, asked) && wasFor(has, name, asked.things))
        )
        .map((name) => [name, asked.things.map(thingKey), asked.restart])
    );

    expect(broken).toEqual([]);
  }
);
