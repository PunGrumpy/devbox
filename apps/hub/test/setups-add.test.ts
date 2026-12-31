import { describe, expect, test } from "bun:test";

import { fleetOf, holdsIt, holdsOf, keysOf, skillThing } from "@/lib/add-fleet";
import { offersOf } from "@/lib/add-offers";
import { pickedWith } from "@/lib/add-picks";
import { accountThing, accountWhyNot, foundIn } from "@/lib/setups-add";
import { asksFor } from "@/lib/setups-give";
import { thingsIn, viewOf } from "@/lib/setups-view";

import {
  item,
  setupOf,
  thing,
} from "../../../packages/cli/test/support/setups";
import { accountOf } from "../../../packages/machine/src/setup";
import type { SetupItem, Thing } from "../../../packages/machine/src/setup";
import { account, setUp } from "./support/copying";
import { refOf } from "./support/skills";

const WORK = {
  ...item("account", "claudeAgent:claudeAgent_work"),
  name: "Work",
};

const holding = (things: readonly SetupItem[]) =>
  setupOf(["desk-1", "laptop"], things);

const idsOf = (things: readonly Thing[]) => things.map(({ id }) => id);

describe("what a person can add", () => {
  const setup = holding([item("tool", "go"), item("agent", "codex", "out")]);

  const machines = [
    setUp(
      "desk-1",
      {
        agents: ["codex"],
        skills: ["acme/skills@review"],
        tools: ["go", "uv"],
      },
      {
        accounts: [
          account("claudeAgent_b", "B"),
          account("claudeAgent_a", "A"),
        ],
      }
    ),
    setUp("laptop", { tools: ["uv"] }),
  ];

  const offered = (kind: Thing["kind"], query = "") => {
    const { groups } = offersOf({
      query,
      fleet: fleetOf(machines, new Map(), foundIn(viewOf(setup, machines))),
      found: [],
      isAll: true,
      mise: null,
      opened: new Set(),
      picked: [],
      place: {
        holds: holdsOf(thingsIn(setup)),
        kinds: [kind],
        name: setup.name,
        others: { behind: null, chosen: [] },
      },
    });

    return groups.flatMap(({ rows }) =>
      rows.flatMap((row) => (row.kind === "offer" ? [row.thing] : []))
    );
  };

  test("starts with what a machine has, each once, and goes on with what devbox installs", () => {
    const tools = idsOf(offered("tool"));

    expect(tools[0]).toBe("uv");
    expect(new Set(tools).size).toBe(tools.length);
    expect(tools).toContain("node");
    expect(tools).not.toContain("go");
    expect(idsOf(offered("agent"))[0]).toBe("codex");
  });

  test("is what the machines have of accounts and skills, by name", () => {
    expect(idsOf(offered("account"))).toEqual([
      "claudeAgent:claudeAgent_a",
      "claudeAgent:claudeAgent_b",
    ]);
    expect(idsOf(offered("skill"))).toEqual(["acme/skills@review"]);
  });

  test("is fewer once somebody types", () => {
    expect(idsOf(offered("tool", " NODE "))).toContain("node");
    expect(idsOf(offered("tool", " NODE "))).not.toContain("uv");
    expect(idsOf(offered("tool", " "))).toContain("uv");
  });
});

test("a skill is there already where its whole repo is", () => {
  const one = skillThing(refOf("acme/skills@review"));
  const all = skillThing(refOf("acme/skills"));

  expect(holdsIt(keysOf([all]), one)).toBe(true);
  expect(holdsIt(keysOf([one]), all)).toBe(false);
  expect(holdsIt(keysOf([thing("tool", "go")]), one)).toBe(false);
});

test("a press picks a thing, and another lets go of it", () => {
  const go = thing("tool", "go");
  const uv = thing("tool", "uv");

  expect(pickedWith([uv], go)).toEqual([uv, go]);
  expect(pickedWith([uv, go], { ...go, id: "GO" })).toEqual([uv]);
});

describe("a new account", () => {
  const setup = holding([WORK]);

  test.each([
    ["", "claudeAgent", "Give it a name."],
    [
      " work ",
      "claudeAgent",
      "Everyday has a Claude Code account with that name already.",
    ],
    [" work ", "codex", null],
    ["x".repeat(65), "codex", "A name has up to 64 characters."],
  ] as const)("called %p for %s", (name, driver, why) => {
    expect(accountWhyNot(setup, [], { driver, name })).toBe(why);
  });

  test("cannot have the name of one that is picked", () => {
    const made = accountThing(setup, [], [], { driver: "codex", name: "Lab" });

    expect(accountWhyNot(setup, [made], { driver: "codex", name: "lab" })).toBe(
      "Everyday has a Codex account with that name already."
    );
  });

  test.each([
    ["Lab", "claudeAgent_lab"],
    ["Client one (EU)", "claudeAgent_client_one_eu"],
    ["งานประจำ", "claudeAgent_account"],
    ["Work", "claudeAgent_work_2"],
    ["Home", "claudeAgent_home_2"],
    ["Away", "claudeAgent_away_2"],
    ["x".repeat(64), `claudeAgent_${"x".repeat(32)}`],
  ])("called %p has the id %s, which nothing on the hub has", (name, id) => {
    const machines = [
      setUp(
        "desk-1",
        {},
        {
          accounts: [account("CLAUDEAGENT_HOME", "Old")],
          copying: {
            off: [],
            rest: [account("claudeAgent_away", "Away")],
            unlisted: 1,
          },
        }
      ),
    ];

    const made = accountThing(setup, [], machines, {
      driver: "claudeAgent",
      name: ` ${name} `,
    });

    expect(accountOf(made.id).id).toBe(id);
    expect(made.name).toBe(name);
    expect(asksFor([made], false)[0]?.accounts).toHaveLength(1);
  });
});
