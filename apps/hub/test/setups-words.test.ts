import { describe, expect, test } from "bun:test";

import { signOutCommand } from "@/lib/copy-ask";
import { freeName, nameToAsk, nameWhyNot } from "@/lib/setups-name";
import { trustLine } from "@/lib/setups-trust";
import { changeWords } from "@/lib/setups-words";

import { item, thing } from "../../../packages/cli/test/support/setups";
import type { SetupChange } from "../../../packages/machine/src/setup";
import { account } from "./support/copying";
import { allowing, machine } from "./support/machine";

const WORK = {
  ...item("account", "claudeAgent:claudeAgent_work"),
  name: "Work",
};

const HUB_KEY = "a".repeat(43);

const SETUP = { things: [WORK, item("tool", "go"), item("skill", "a/b@c")] };

const change = (
  what: SetupChange["what"],
  machines: readonly string[] = []
) => ({
  at: "2026-12-29T08:00:00.000Z",
  by: "octocat",
  id: "1",
  machines,
  what,
});

const go = { id: "go", kind: "tool" } as const;
const work = { id: WORK.id, kind: "account" } as const;

describe("a change of a setup", () => {
  test.each([
    [
      ["Made from desk-1 and laptop", "Added Work and Go"],
      change({
        add: [WORK, thing("tool", "go")],
        join: ["desk-1", "laptop"],
        name: "Everyday",
        shares: true,
      }),
    ],
    [["Stopped sharing"], change({ shares: false })],
    [["Named Work"], change({ name: "Work" })],
    [["mini joined"], change({ join: ["mini"] })],
    [
      ["mini joined", "Kept Go on mini alone"],
      change({
        join: ["mini"],
        keep: [{ ...go, machine: "mini", want: "has" }],
      }),
    ],
    [
      ["laptop joined the hub again as mini"],
      change({ renamed: { from: "laptop", to: "mini" } }),
    ],
    [
      ["laptop joined the hub again as mini", "laptop left"],
      change({ leave: ["laptop"], renamed: { from: "laptop", to: "mini" } }),
    ],
    [["3 machines left"], change({ leave: ["a", "b", "c"] })],
    [["Took out Work"], change({ drop: [work] })],
    [
      ["Took out gone"],
      change({ drop: [{ id: "claudeAgent:gone", kind: "account" }] }),
    ],
    [
      ["Left Work out on laptop and mini"],
      change({
        keep: [
          { ...work, machine: "laptop", want: "not" },
          { ...work, machine: "mini", want: "not" },
        ],
      }),
    ],
    [
      ["Let Work follow the setup on laptop again"],
      change({ keep: [{ ...work, machine: "laptop", want: null }] }),
    ],
    [
      ["Added Go"],
      change({
        add: [thing("tool", "go")],
        keep: [{ ...go, machine: "mini", want: null }],
      }),
    ],
    [
      ["Added 2 skills and 1 tool"],
      change({
        add: [
          thing("tool", "go"),
          thing("skill", "a/b@c"),
          thing("skill", "d/e"),
        ],
      }),
    ],
  ])("says %p", (words, said) => {
    expect(changeWords(SETUP, said)).toEqual(words);
  });
});

describe("the name of a setup", () => {
  const kept = [
    { id: "1", name: "Everyday" },
    { id: "2", name: "งานประจำ" },
  ];

  test.each([
    ["", null, "Give it a name."],
    ["   ", null, "Give it a name."],
    ["EVERYDAY", null, "This hub has a setup with that name already."],
    ["EVERYDAY", "1", undefined],
    [" งานประจำ ", "1", "This hub has a setup with that name already."],
    ["Servers", null, undefined],
    ["Devbox", null, "The files every machine starts with have that name."],
  ])("typed as %p for the setup %p", (typed, id, why) => {
    expect(nameWhyNot(typed, id, kept)).toBe(why);
  });

  test("says why the hub would not take it, as a sentence", () => {
    expect(nameWhyNot("x".repeat(61), null, kept)).toMatch(/^[A-Z].*\.$/u);
    expect(nameToAsk("  Work  ")).toBe("Work");
  });

  test("that a new one starts with is free", () => {
    expect(freeName([])).toBe("Everyday");
    expect(freeName(kept)).toBe("Everyday 2");
    expect(freeName([...kept, { id: "3", name: "everyday 2" }])).toBe(
      "Everyday 3"
    );
  });
});

const carriedFor = (user: string, ...ops: readonly string[]) => ({
  ...allowing("edge-7", ...ops),
  workspace: { heardAt: null, missing: null, user },
});

describe("the command that has a machine trust this hub", () => {
  const TRUST = {
    hub: { key: HUB_KEY, url: "https://hub.example.com" },
    hubKey: HUB_KEY,
  };

  test("is devbox up where a person's own service carries it", () => {
    expect(trustLine(machine("laptop"), TRUST)).toBe(
      `devbox up --spoke --trust=${HUB_KEY}`
    );
    expect(trustLine(machine("laptop"), { hub: null, hubKey: "" })).toBeNull();
  });

  test("is devboxd enroll where devboxd does, since devbox up leaves the flag out there", () => {
    const line = trustLine(carriedFor("sam", "restart"), TRUST);

    expect(line).toStartWith("sudo devboxd enroll ");
    expect(line).not.toContain("devbox up");
    expect(line).toMatch(/--ops[= ]restart,workspace\b/u);
    expect(line).toEndWith("--workspace sam");
  });

  test("is none where a word of it could be read as more than a word", () => {
    expect(trustLine(carriedFor("sam; reboot"), TRUST)).toBeNull();
    expect(trustLine(allowing("edge-7"), TRUST)).toBeNull();
    expect(trustLine(carriedFor("sam"), { ...TRUST, hub: null })).toBeNull();
  });
});

test.each([
  [
    account("claudeAgent_2", "Work"),
    "CLAUDE_CONFIG_DIR=~/.agent-accounts/claudeAgent_2 claude auth logout",
  ],
  [
    account("codex_1", "Codex", { driver: "codex" }),
    "CODEX_HOME=~/.agent-accounts/codex_1 codex logout",
  ],
  [account("claudeAgent", "Claude", { home: "default" }), "claude auth logout"],
  [account("a; reboot", "Work"), null],
  [account("cursor_1", "Work", { driver: "cursor" }), null],
])("the command that signs %p out where it lives", (each, command) => {
  expect(signOutCommand(each)).toBe(command);
});
