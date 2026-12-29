import { describe, expect, test } from "bun:test";

import {
  accountThing,
  accountWhyNot,
  bringsSkill,
  flipped,
  offeredOf,
  reposOf,
  searched,
  skillThing,
} from "@/lib/setups-add";
import { asksFor } from "@/lib/setups-give";
import { viewOf } from "@/lib/setups-view";
import { refsOf } from "@/lib/skills";

import {
  item,
  setupOf,
  thing,
} from "../../../packages/cli/test/support/setups";
import { accountOf } from "../../../packages/machine/src/setup";
import type { SetupItem, Thing } from "../../../packages/machine/src/setup";
import { account, setUp } from "./support/copying";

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

  const offered = (kind: Thing["kind"]) =>
    idsOf(offeredOf(setup, viewOf(setup, machines), kind));

  test("starts with what a machine has, each once, and goes on with what devbox installs", () => {
    const tools = offered("tool");

    expect(tools[0]).toBe("uv");
    expect(new Set(tools).size).toBe(tools.length);
    expect(tools).toContain("node");
    expect(tools).not.toContain("go");
    expect(offered("agent")[0]).toBe("codex");
  });

  test("is what the machines have of accounts and skills, by name", () => {
    expect(offered("account")).toEqual([
      "claudeAgent:claudeAgent_a",
      "claudeAgent:claudeAgent_b",
    ]);
    expect(offered("skill")).toEqual(["acme/skills@review"]);
  });

  test("is fewer once somebody types", () => {
    const tools = offeredOf(setup, viewOf(setup, machines), "tool");

    expect(idsOf(searched(tools, " NODE "))).toEqual(["node"]);
    expect(searched(tools, " ")).toBe(tools);
  });
});

test("a skill is there already where its whole repo is", () => {
  const [one = expect.unreachable()] = refsOf(["acme/skills@review"]);
  const [all = expect.unreachable()] = refsOf(["acme/skills"]);

  expect(bringsSkill([skillThing(all)], one)).toBe(true);
  expect(bringsSkill([skillThing(one)], all)).toBe(false);
  expect(bringsSkill([thing("tool", "go")], one)).toBe(false);
  expect(
    reposOf([skillThing(all), skillThing(one), thing("tool", "go")])
  ).toEqual(["acme/skills"]);
});

test("a press picks a thing, and another lets go of it", () => {
  const go = thing("tool", "go");
  const uv = thing("tool", "uv");

  expect(flipped([uv], go)).toEqual([uv, go]);
  expect(flipped([uv, go], { ...go, id: "GO" })).toEqual([uv]);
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
