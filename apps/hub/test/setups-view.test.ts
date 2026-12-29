import { describe, expect, test } from "bun:test";

import { linkedOf } from "@/lib/setups-form";
import { ALL, pickedRows, shownOptions } from "@/lib/setups-picking";
import {
  calledOf,
  isOdd,
  kindWords,
  oddWords,
  placeWord,
  placeWords,
  repoWords,
  rowPlaces,
  setupOf,
  shortName,
  thingKey,
  viewOf,
} from "@/lib/setups-view";

import { seeded } from "../../../packages/cli/test/search/search";
import {
  item,
  keep,
  setupOf as sharing,
  thing,
} from "../../../packages/cli/test/support/setups";
import { standingsOf } from "../../../packages/machine/src/setup";
import { account, setUp } from "./support/copying";
import { fleetFor } from "./support/setups-fleet";

const LONG = "ci-runner-prod-eu-west-1-arm64-000123";

describe("names", () => {
  test.each([
    ["Claude Code", thing("agent", "claude")],
    ["review", thing("skill", "acme-tools/agent-skills@review")],
    ["agent-skills", thing("skill", "acme-tools/agent-skills")],
    ["Work", thing("account", "claudeAgent:claudeAgent_work", "Work")],
  ])("calls it %s", (called, what) => {
    expect(calledOf(what)).toBe(called);
  });

  test("tell a skill from the repo that brings every one", () => {
    expect(repoWords(thing("skill", "acme/skills@review"))).toBe("acme/skills");
    expect(repoWords(thing("skill", "acme/skills"))).toBe(
      "acme/skills, every skill"
    );
    expect(repoWords(thing("tool", "go"))).toBeNull();
  });

  test("of machines are short where they are long, and keep both ends", () => {
    expect(shortName("desk-1")).toBe("desk-1");
    expect(shortName(LONG)).toBe("ci-runner…0123");
    expect(placeWords(["a", "b"])).toBe("a and b");
    expect(placeWords(["a", "b", "c"])).toBe("3 machines");
    expect(rowPlaces(["laptop", "mini"])).toBe("laptop and mini");
    expect(rowPlaces([LONG])).toBe("ci-runner…0123");
    expect(rowPlaces([LONG, "mini"])).toBe("2 machines");
  });

  test("count things by kind", () => {
    expect(kindWords([])).toBe("");
    expect(kindWords([thing("tool", "go")])).toBe("1 tool");
    expect(
      kindWords([
        thing("agent", "codex"),
        thing("account", "codex:codex_1"),
        thing("account", "codex:codex_2"),
        thing("skill", "acme/skills"),
      ])
    ).toBe("2 accounts, 1 skill and 1 agent");
  });
});

const REX = item("app", "rex");
const GO = item("tool", "go");

const WORK = {
  ...item("account", "claudeAgent:claudeAgent_work"),
  name: "Work",
};

const HAS_ALL = { apps: ["t3", "rex"], tools: ["go"] } as const;

const working = (id: number, signedIn = true) => ({
  accounts: [account("claudeAgent_work", "Work", { sameAs: id, signedIn })],
});

const rowIn = (
  setup: ReturnType<typeof sharing>,
  machines: readonly ReturnType<typeof setUp>[]
) => {
  const [row] = viewOf(setup, machines).rows;

  return row ?? expect.unreachable();
};

const isSeen = (machine: string, id: string) =>
  machine === "laptop" && id === "claudeAgent_work";

describe("what a row says", () => {
  const three = ["desk-1", "laptop", "studio"];

  test.each([
    [null, REX, [setUp("desk-1", HAS_ALL), setUp("laptop", HAS_ALL)], []],
    ["missing on laptop", GO, [setUp("desk-1", HAS_ALL), setUp("laptop")], []],
    [
      "no Mac build for laptop",
      REX,
      [setUp("desk-1", HAS_ALL), setUp("laptop", {}, { kind: "mac" })],
      [],
    ],
    [
      "no T3 Code on laptop",
      WORK,
      [setUp("desk-1", {}, working(1)), setUp("laptop", {}, { t3: null })],
      [],
    ],
    [
      "sign in on laptop",
      WORK,
      [setUp("desk-1", {}, working(1)), setUp("laptop", {}, working(1, false))],
      [],
    ],
    [
      "laptop has another Work",
      WORK,
      [setUp("desk-1", {}, working(1)), setUp("laptop", {}, working(2))],
      [],
    ],
    [
      "not on laptop",
      GO,
      [setUp("desk-1", HAS_ALL), setUp("laptop")],
      [keep("laptop", GO, "not")],
    ],
    [
      "laptop keeps its own",
      GO,
      [setUp("desk-1", HAS_ALL), setUp("laptop", HAS_ALL)],
      [keep("laptop", GO, "has")],
    ],
    [
      "differs on laptop and studio",
      REX,
      [
        setUp("desk-1", HAS_ALL),
        setUp("laptop", {}, { kind: "mac" }),
        setUp("studio"),
      ],
      [],
    ],
    [
      "missing on 3 machines",
      GO,
      [setUp("desk-1"), setUp("laptop"), setUp("studio")],
      [],
    ],
  ])("is %p", (words, listed, machines, keeps) => {
    const names = three.slice(0, machines.length);
    const row = rowIn(sharing(names, [listed], { keeps }), machines);

    expect(oddWords(row)).toBe(words);
    expect(isOdd(row)).toBe(words !== null);
  });

  test("of a machine is a word or two, and says when it does not say", () => {
    const away = {
      chosen: null,
      installed: null,
      runs: null,
      state: "offline",
    };

    const setup = sharing(["desk-1", "laptop"], [GO]);

    const { places } = rowIn(setup, [
      setUp("desk-1", HAS_ALL),
      { ...setUp("laptop"), ...away, state: "offline" },
    ]);

    expect(places.map(placeWord)).toEqual([null, "does not say"]);
  });

  test("of a sign-in this page saw is that it is done, before the machine says so", () => {
    const setup = sharing(["laptop"], [WORK]);
    const laptop = setUp("laptop", {}, working(1, false));

    expect(viewOf(setup, [laptop]).rows.some(isOdd)).toBe(true);
    expect(viewOf(setup, [laptop], isSeen).rows.some(isOdd)).toBe(false);
  });
});

const SEEDS = Array.from({ length: 100 }, (_, seed) => seed);

const drawn = (seed: number) => {
  const random = seeded(seed);
  const machines = fleetFor(random);
  const picked = machines.slice(0, 1 + random.int(machines.length));

  return { machines, setup: linkedOf(picked, new Map(), null).draft };
};

describe("the page of a setup", () => {
  test.each(SEEDS)(
    "shows each thing of each machine that shares it in one place, with seed %d",
    (seed) => {
      const { machines, setup } = drawn(seed);
      const { alone, found, rows } = viewOf(setup, machines);

      const shown = [
        ...rows.flatMap(({ key, places }) =>
          places.map(({ machine }) => `${machine} ${key}`)
        ),
        ...found.map(
          ({ machine, thing: what }) => `${machine} ${thingKey(what)}`
        ),
        ...alone.flatMap(({ key, places }) =>
          places.map(({ machine }) => `${machine} ${key}`)
        ),
      ];

      const judged = standingsOf(setup, machines).flatMap(
        ({ machine, standings }) =>
          standings.map(({ thing: what }) => `${machine} ${thingKey(what)}`)
      );

      expect(shown.toSorted()).toEqual(judged.toSorted());
    }
  );

  test.each(SEEDS)(
    "counts for each tab the rows it then shows, with seed %d",
    (seed) => {
      const { machines, setup } = drawn(seed);
      const { rows } = viewOf(setup, machines);

      for (const { count, key } of shownOptions(rows, true)) {
        expect(pickedRows(rows, { ...ALL, shown: key })).toHaveLength(count);
      }

      const odd = pickedRows(rows, { ...ALL, shown: "differs" });

      const byMachine = machines.flatMap(({ name }) =>
        pickedRows(rows, { ...ALL, on: name })
      );

      expect(new Set(byMachine)).toEqual(new Set(odd));
    }
  );

  test("finds a row by its name, its repo or a part of both", () => {
    const setup = sharing(
      ["desk-1"],
      [item("skill", "acme-tools/agent-skills@review"), GO]
    );

    const { rows } = viewOf(setup, [setUp("desk-1")]);

    const found = (query: string) =>
      pickedRows(rows, { ...ALL, query }).map(({ key }) => key);

    expect(found(" REV acme ")).toEqual([
      "skill/acme-tools/agent-skills@review",
    ]);
    expect(found("go")).toEqual(["tool/go"]);
    expect(found("  ")).toHaveLength(2);
    expect(found("nothing")).toEqual([]);
  });

  test("is that of the one setup a machine shares, whatever the case of its name", () => {
    const setup = sharing(["Desk-1"], []);

    expect(setupOf([sharing([], []), setup], "desk-1")).toBe(setup);
    expect(setupOf([setup], "laptop")).toBeNull();
  });
});
