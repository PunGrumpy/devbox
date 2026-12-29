import { describe, expect, test } from "bun:test";

import type { Copying } from "@/lib/copying";
import type { Machine } from "@/lib/machines";
import {
  canUpdate,
  lineOf,
  lineWords,
  manyNamed,
  restartWords,
} from "@/lib/setups-lines";

import {
  item,
  setupOf,
  unsaid,
} from "../../../packages/cli/test/support/setups";
import { standingsOf } from "../../../packages/machine/src/setup";
import type { SetupItem } from "../../../packages/machine/src/setup";
import { account, setUp } from "./support/copying";

const WORK = {
  ...item("account", "claudeAgent:claudeAgent_work"),
  name: "Work",
};

const GO = item("tool", "go");
const REX = item("app", "rex");

const KEYS = new Set(["tool/go"]);

const OFF = {
  chosen: null,
  installed: null,
  runs: null,
  state: "offline",
} satisfies Partial<Machine>;

const saidOf = (
  machine: Machine,
  things: readonly SetupItem[],
  copying: Copying | null = null
) => {
  const [standings] = standingsOf(setupOf(["mini"], things), [machine]);

  if (standings === undefined) {
    throw new Error("nobody judged mini");
  }

  const line = lineOf({ copying, machine, standings });

  return [lineWords(line, "3d ago"), canUpdate(line)] as const;
};

const mini = (over: Partial<Machine> = {}) =>
  setUp("mini", { apps: ["t3"] }, over);

const stopped = (waits: boolean, why: string | null) =>
  ({ keys: KEYS, phase: "stopped", run: "1", waits, why }) satisfies Copying;

describe("the line of a machine", () => {
  test.each([
    ["Has it all", false, [], {}, null],
    ["1 thing behind", true, [GO], {}, null],
    ["2 things behind", true, [GO, REX], {}, null],
    [
      "Getting 1 thing",
      false,
      [GO],
      {},
      { hasMore: false, keys: KEYS, phase: "asking" },
    ],
    [
      "Getting what it lacks",
      false,
      [GO],
      {},
      { hasMore: false, keys: new Set(), phase: "asking" },
    ],
    [
      "Has it. The hub hears so in a minute",
      false,
      [GO],
      {},
      { keys: KEYS, phase: "done", run: "1" },
    ],
    [
      "The disk is full.",
      true,
      [GO],
      {},
      { keys: KEYS, message: "The disk is full.", phase: "refused" },
    ],
    ["It stopped, and said nothing.", true, [GO], {}, stopped(false, null)],
    [
      "Waits to restart T3 Code. Agent sessions are open.",
      true,
      [REX],
      {},
      stopped(true, null),
    ],
    ["Has it all", false, [], {}, stopped(false, "Out of memory.")],
    ["Offline, seen 3d ago", false, [GO], OFF, null],
    [
      "Takes nothing from this hub. 1 behind",
      false,
      [GO],
      { spoke: "untrusted" },
      null,
    ],
    ["Setting itself up. 1 behind", false, [GO], { settingUp: true }, null],
    [
      "1 account to sign in",
      false,
      [WORK],
      { accounts: [account("claudeAgent_work", "Work", { signedIn: false })] },
      null,
    ],
  ] satisfies readonly (readonly [
    string,
    boolean,
    readonly SetupItem[],
    Partial<Machine>,
    Copying | null,
  ])[])("says %p", (words, takesUpdate, things, over, copying) => {
    expect(saidOf(mini(over), things, copying)).toEqual([words, takesUpdate]);
  });

  test("says that a machine takes nothing before its devbox is newer", () => {
    const { copying: _, ...older } = mini();

    expect(saidOf(older, [GO])).toEqual([
      "Needs a newer devbox. 1 behind",
      false,
    ]);
  });

  test.each([
    ["Has not said all of what it has", [item("app", "t3"), WORK]],
    ["1 thing behind", [GO, WORK]],
    ["Has it all", [item("app", "t3")]],
  ] as const)(
    "says %p while T3 Code there has not said its accounts",
    (words, things) => {
      expect(saidOf(unsaid(mini()), things)[0]).toBe(words);
    }
  );

  test("says that a machine does not say what it has", () => {
    expect(
      saidOf(unsaid(mini({ ...OFF, state: "online", t3: null })), [GO])
    ).toEqual(["Does not say what it has", false]);
  });

  test("says that the hub lists the machine no more", () => {
    const line = lineOf({
      copying: null,
      machine: null,
      standings: { machine: "mini", standings: [] },
    });

    expect(lineWords(line, null)).toBe("Not on this hub any more");
  });
});

describe("a question before T3 Code restarts", () => {
  test("names what restarts it and where", () => {
    expect(
      restartWords([
        { machine: "laptop", restarts: ["Rex"] },
        { machine: "desk-1", restarts: [] },
        { machine: "mini", restarts: ["Rex", "Codex"] },
      ])
    ).toBe(
      "Installing Rex and Codex restarts T3 Code on laptop and mini, which ends the agent sessions open in it."
    );
  });

  test("is not asked where nothing restarts", () => {
    expect(restartWords([{ machine: "desk-1", restarts: [] }])).toBeNull();
  });
});

test.each([
  [[], ""],
  [["a"], "a"],
  [["a", "b"], "a and b"],
  [["a", "b", "c", "d"], "a, b, c and d"],
  [["a", "b", "c", "d", "e"], "a, b, c and 2 more"],
])("the names %p read as %p", (names, words) => {
  expect(manyNamed(names)).toBe(words);
});
