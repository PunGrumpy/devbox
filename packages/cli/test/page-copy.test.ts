import { describe, expect, test } from "bun:test";

import {
  ACCOUNT_DRIVERS,
  accountHome,
  AccountToAdd,
  parseAccounts,
} from "@devbox/machine/accounts.ts";
import { waitsForRestart, whyStopped } from "@devbox/machine/run-tail.ts";
import { Option, Result, Schema } from "effect";

import {
  ACCOUNT_DRIVERS as PAGE_DRIVERS,
  accountToAsk,
  copyAsks,
  isAccountId,
  signInCommand,
} from "../../../apps/hub/lib/copy-ask.ts";
import type { CopyAsk } from "../../../apps/hub/lib/copy-ask.ts";
import { AGENTS, APPS, TOOLS } from "../../../apps/hub/lib/recipe.ts";
import { refsOf } from "../../../apps/hub/lib/skills.ts";
import { fieldsFor, MAX_APPLY_BYTES } from "../src/hub/act.ts";
import { T3_RUNS_ON } from "../src/machine/agree.ts";
import { SIGNED_IN } from "./support/callers.ts";
import {
  accountsField,
  copyOn,
  machineToCopyTo,
  WORK,
} from "./support/copying.ts";

const IDS = [
  "claudeAgent_2",
  "codex-1",
  "a1",
  "claudeAgent",
  "codex",
  "2nd",
  "_a1",
  "a/b1",
  "../a1",
  "a 1",
  "a1\n",
  "é1",
  "",
  `a${"1".repeat(63)}`,
  `a${"1".repeat(64)}`,
];

const NAMES = [
  "Work",
  "  Work  ",
  "งานหลัก",
  "👩‍💻".repeat(30),
  "\u202Eknil",
  "two\nlines",
  "a\u2028b",
  "tab\there",
  "\uD800",
  '"quoted" \\ back',
  "x".repeat(200),
  `${"x".repeat(63)} y`,
  "   ",
  "",
  "key [redacted]",
];

const COLORS = ["#7c3aed", "#7C3AED", "#fff", "red", "#7c3aed;", "", undefined];

const takesId = (id: string) =>
  Result.isSuccess(
    parseAccounts(JSON.stringify([{ id, driver: "codex", name: "Work" }]))
  );

const accepted = (ask: CopyAsk) =>
  fieldsFor(
    "copy",
    {
      body: JSON.stringify(ask),
      caller: SIGNED_IN,
      url: "/api/machines/build-2/copy",
    },
    { name: "build-2", chosen: null }
  );

const NOTHING: CopyAsk = {
  accounts: [],
  agents: [],
  apps: [],
  restart: false,
  skills: [],
  tools: [],
};

const accountsOf = (count: number, name: string) =>
  Array.from({ length: count }, (_, i) =>
    accountToAsk(
      { color: "#7c3aed", id: `claudeAgent_${i + 1}`, name },
      "claudeAgent"
    )
  );

describe("the hub page's copy", () => {
  test("knows the agents a machine keeps accounts of", () => {
    expect(PAGE_DRIVERS).toEqual(ACCOUNT_DRIVERS);
  });

  test("offers an account by exactly the ids a machine takes", () => {
    for (const id of IDS) {
      expect({ id, page: isAccountId(id) }).toEqual({ id, page: takesId(id) });
    }

    expect(IDS.filter(isAccountId)).toHaveLength(4);
  });

  test("makes of every name and colour an account a machine takes", () => {
    for (const name of NAMES) {
      for (const color of COLORS) {
        const asked = accountToAsk({ color, name, id: "codex_1" }, "codex");

        expect({
          asked,
          takes: Option.isSome(Schema.decodeUnknownOption(AccountToAdd)(asked)),
        }).toEqual({ asked, takes: true });
      }
    }
  });

  test("signs an account in to the home the machine made for it, by an id a shell reads as one word", () => {
    for (const id of IDS.filter(isAccountId)) {
      expect(
        signInCommand({ driver: "claudeAgent", home: "account", id })
      ).toBe(`CLAUDE_CONFIG_DIR=${accountHome(id)} claude auth login`);
      expect(signInCommand({ driver: "codex", home: "account", id })).toBe(
        `CODEX_HOME=${accountHome(id)} codex login --device-auth`
      );
    }

    for (const id of [...IDS.filter((each) => !isAccountId(each)), "a;b1"]) {
      expect(
        signInCommand({ driver: "claudeAgent", home: "account", id })
      ).toBeNull();
    }
  });

  test("knows no command for a home that devbox did not make, or for another agent", () => {
    const id = "claudeAgent_2";

    expect(signInCommand({ driver: "claudeAgent", home: "default", id })).toBe(
      "claude auth login"
    );
    expect(signInCommand({ driver: "claudeAgent", id })).toBeNull();
    expect(signInCommand({ driver: "cursor", home: "default", id })).toBeNull();
  });

  test("asks for everything in requests the hub takes, however much there is", () => {
    const whole: CopyAsk = {
      accounts: accountsOf(32, "👩‍💻 The night shift, second desk"),
      agents: AGENTS.map(({ id }) => id),
      apps: APPS.map(({ id }) => id),
      restart: true,
      skills: refsOf(
        Array.from(
          { length: 60 },
          (_, i) => `an-owner-${i}/a-repo-of-skills@skill-number-${i}`
        )
      ),
      tools: TOOLS.map(({ id }) => id),
    };

    const asks = copyAsks(whole);

    expect(asks.length).toBeGreaterThan(1);
    expect(
      asks.filter(
        (ask) => Buffer.byteLength(JSON.stringify(ask)) > MAX_APPLY_BYTES
      )
    ).toEqual([]);
    expect(asks.map((ask) => Result.getOrThrow(accepted(ask)).restart)).toEqual(
      asks.map(() => "yes")
    );
    expect(asks.flatMap(({ accounts }) => accounts)).toEqual([
      ...whole.accounts,
    ]);
    expect(asks.flatMap(({ skills }) => skills)).toEqual([...whole.skills]);
    expect(asks.flatMap(({ agents }) => agents)).toEqual([...whole.agents]);
    expect(asks[0]).toMatchObject({ apps: whole.apps, tools: whole.tools });
  });

  test("asks once for what one request holds, and never for nothing", () => {
    expect(copyAsks(NOTHING)).toEqual([]);

    const ten: CopyAsk = { ...NOTHING, accounts: accountsOf(12, "Work") };

    expect(copyAsks(ten)).toEqual([ten]);
    expect(Result.isSuccess(accepted(ten))).toBe(true);
  });

  test("knows in a log that a machine waits for a yes to restart T3 Code", () => {
    expect(waitsForRestart(["working", `error: … ${T3_RUNS_ON}`])).toBe(true);
    expect(waitsForRestart(["error: the disk is full"])).toBe(false);
  });

  test("reads why a copy stopped, and what to do next, from what devbox prints", async () => {
    const { m } = await machineToCopyTo([
      "--apps",
      "herdr",
      "--skills",
      "none",
    ]);

    const { code, err } = await copyOn(m, { accounts: accountsField(WORK) });

    expect(code).toBe(1);
    expect(whyStopped(err.split("\n"))).toBe(
      "T3 Code is not on this machine, so Work cannot be set up. Copy T3 Code too, and the accounts come with it."
    );
    expect(whyStopped(["Installing Go", "tar: no space left", ""])).toBe(
      "Tar: no space left."
    );
    expect(whyStopped([])).toBeNull();
  });
});
