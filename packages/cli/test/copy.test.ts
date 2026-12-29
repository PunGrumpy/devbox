import { describe, expect, test } from "bun:test";
import {
  existsSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Effect } from "effect";

import { T3_RUNS_ON } from "../src/machine/agree.ts";
import {
  accountsField,
  copyInRun,
  copyInTrouble,
  copyOn,
  homeOn,
  ITS_OWN,
  listsOn,
  machineToCopyTo,
  modeOf,
  openSessionsOn,
  t3SettingsFile,
  t3SettingsOn,
  TEAM,
  upOn,
  WORK,
} from "./support/copying.ts";
import { recordedUp, write } from "./support/files.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, waitFor } from "./support/run.ts";

const restarts = (m: FakeMachine) =>
  m.calls.filter((argv) => argv.join(" ").endsWith("restart t3code.service"))
    .length;

const instancesOn = (m: FakeMachine) => t3SettingsOn(m).providerInstances;

const bothAdded = {
  claudeAgent_work: {
    accentColor: "#2563eb",
    config: { homePath: "~/.agent-accounts/claudeAgent_work" },
    displayName: "Work",
    driver: "claudeAgent",
    enabled: true,
  },
  codex_team: {
    config: { homePath: "~/.agent-accounts/codex_team" },
    displayName: "Team",
    driver: "codex",
    enabled: true,
  },
};

describe("a copy of a setup", () => {
  test("adds the lists through one devbox up with the machine's own flags, then the accounts", async () => {
    const { m, ups } = await machineToCopyTo();
    const flags = recordedUp(m);

    const r = await copyOn(m, {
      accounts: accountsField(WORK, TEAM),
      agents: "codex",
      apps: "rex",
      skills: "acme/skills@two",
      tools: "rust",
    });

    expect(r).toMatchObject({ code: 0 });
    expect(ups).toEqual([
      [
        ...flags,
        "--agents",
        "claude,codex",
        "--apps",
        "t3,rex,herdr",
        "--tools",
        "go,rust",
        "--skills",
        "acme/skills@one,acme/skills@two",
        "--no-restart",
      ],
    ]);
    expect(await listsOn(m)).toEqual({
      agents: ["claude", "codex"],
      apps: ["t3", "rex", "herdr"],
      skills: ["acme/skills@one", "acme/skills@two"],
      tools: ["go", "rust"],
    });
    expect(recordedUp(m)).toEqual(flags);
    expect(instancesOn(m)).toEqual(bothAdded);
    expect(r.err).toContain("accounts: added Work and Team to T3 Code");
  });

  test("gives each account a folder of its owner's alone, and Claude Code's the rules and skills of the rest", async () => {
    const { m } = await machineToCopyTo();
    const rules = path.join(m.home, ".config/devbox/AGENTS.md");
    write(rules, "be kind\n");

    expect(
      await copyOn(m, { accounts: accountsField(WORK, TEAM) })
    ).toMatchObject({ code: 0 });

    const work = homeOn(m, WORK.id);
    expect([
      modeOf(path.dirname(work)),
      modeOf(work),
      modeOf(homeOn(m, TEAM.id)),
    ]).toEqual(["700", "700", "700"]);
    expect(readlinkSync(path.join(work, "CLAUDE.md"))).toBe(rules);
    expect(readlinkSync(path.join(work, "skills/one"))).toBe(
      path.join(m.home, ".claude/skills/one")
    );
  });

  test("of accounts alone runs no devbox up, and restarts nothing", async () => {
    const { m, ups } = await machineToCopyTo();
    openSessionsOn(m, 3);
    m.latest = "0.9.0";
    const before = restarts(m);

    expect(await copyInRun(m, { accounts: accountsField(WORK) })).toMatchObject(
      {
        code: 0,
      }
    );
    expect(ups).toEqual([]);
    expect(restarts(m)).toBe(before);
  });

  test("changes nothing the second time, and finishes what a first one left", async () => {
    const { m, ups } = await machineToCopyTo();
    await copyOn(m, { accounts: accountsField(WORK) });
    writeFileSync(path.join(homeOn(m, WORK.id), "history"), "mine");
    const before = readFileSync(t3SettingsFile(m), "utf-8");

    const again = await copyOn(m, { accounts: accountsField(WORK) });
    expect(again).toMatchObject({ code: 0 });
    expect(again.err).toContain("here already, and left as they are: Work");
    expect(readFileSync(t3SettingsFile(m), "utf-8")).toBe(before);

    await copyOn(m, { accounts: accountsField(WORK, TEAM) });
    expect(instancesOn(m)).toEqual(bothAdded);
    expect(
      readFileSync(path.join(homeOn(m, WORK.id), "history"), "utf-8")
    ).toBe("mine");
    expect(ups).toEqual([]);
  });

  test("uses a folder that is there as it is", async () => {
    const { m } = await machineToCopyTo();
    const login = path.join(homeOn(m, WORK.id), ".credentials.json");
    write(login, "made-up");

    await copyOn(m, { accounts: accountsField(WORK) });
    expect(readFileSync(login, "utf-8")).toBe("made-up");
    expect(instancesOn(m)).toHaveProperty(WORK.id);
  });

  test("keeps an account that is there with another name, colour, home or agent, on or off, and says so", async () => {
    const { m } = await machineToCopyTo();

    const mine = {
      claudeAgent_work: {
        config: { homePath: "/srv/mine" },
        displayName: "Mine",
        driver: "claudeAgent",
        enabled: false,
      },
      codex_team: { displayName: "Not a Codex", driver: "claudeAgent" },
      codex_Side: { driver: "codex" },
    };

    const text = JSON.stringify({
      ...t3SettingsOn(m),
      providerInstances: mine,
    });

    writeFileSync(t3SettingsFile(m), text);

    const r = await copyOn(m, {
      accounts: accountsField(WORK, TEAM, {
        driver: "codex",
        id: "codex_side",
        name: "Side",
      }),
    });

    expect(r.code).toBe(1);
    expect(r.err).toContain("here already, and left as they are: Work");
    expect(r.err).toContain(
      "Team, since T3 Code has another account here by the id codex_team"
    );
    expect(r.err).toContain(
      "Side, since T3 Code has another account here by the id codex_side"
    );
    expect(readFileSync(t3SettingsFile(m), "utf-8")).toBe(text);
    expect(existsSync(homeOn(m, "codex_side"))).toBe(false);
  });

  test("adds the accounts it can where one folder is taken, and says which it could not", async () => {
    const { m } = await machineToCopyTo();
    write(homeOn(m, WORK.id), "a file");

    const r = await copyOn(m, { accounts: accountsField(WORK, TEAM) });
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      `Work, since ${homeOn(m, WORK.id)} cannot be its folder`
    );
    expect(instancesOn(m)).toEqual({ codex_team: bothAdded.codex_team });
    expect(readFileSync(homeOn(m, WORK.id), "utf-8")).toBe("a file");
  });

  test("leaves T3 Code's settings alone where they are not what devbox knows", async () => {
    const { m } = await machineToCopyTo();
    writeFileSync(t3SettingsFile(m), '{"theme":"dark",} // mine');

    const r = await copyOn(m, { accounts: accountsField(WORK) });
    expect(r.code).toBe(1);
    expect(r.err).toContain("so it left them alone");
    expect(readFileSync(t3SettingsFile(m), "utf-8")).toBe(
      '{"theme":"dark",} // mine'
    );
    expect(existsSync(homeOn(m, WORK.id))).toBe(false);
  });

  test("says that accounts need T3 Code on a machine without it, and brings both together", async () => {
    const { m } = await machineToCopyTo([
      "--agents",
      "claude",
      "--apps",
      "herdr",
      "--tools",
      "none",
      "--skills",
      "none",
    ]);

    const alone = await copyOn(m, { accounts: accountsField(WORK) });
    expect(alone.code).toBe(1);
    expect(alone.err).toContain(
      "T3 Code is not on this machine, so Work cannot be set up"
    );
    expect(existsSync(t3SettingsFile(m))).toBe(false);

    const both = await copyOn(m, {
      accounts: accountsField(WORK),
      apps: "t3",
    });

    expect(both).toMatchObject({ code: 0 });
    expect(instancesOn(m)).toHaveProperty(WORK.id);
  });

  test("adds no account when devbox up failed, and the same copy finishes the work", async () => {
    const { m } = await machineToCopyTo();
    const { respond } = m;

    m.respond = (argv, env) =>
      argv.join(" ").includes("restart t3code.service")
        ? { code: 1, stderr: "made-up failure", stdout: "" }
        : respond(argv, env);

    const fields = { accounts: accountsField(WORK), agents: "codex" };
    const failed = await copyOn(m, fields);
    expect(failed.code).toBe(1);
    expect(failed.err).toContain("the accounts come after it");
    expect(instancesOn(m)).toBeUndefined();

    m.respond = respond;
    expect(await copyOn(m, fields)).toMatchObject({ code: 0 });
    expect(instancesOn(m)).toHaveProperty(WORK.id);
  });
});

describe("a copy that needs T3 Code to restart while agents work", () => {
  test("stops, ends no session and says how many there are, until a person says yes", async () => {
    const { m, said } = await machineToCopyTo();
    openSessionsOn(m, 2);
    const before = restarts(m);
    const fields = { accounts: accountsField(WORK), agents: "codex" };

    const r = await copyInRun(m, fields);
    expect(r.code).toBe(1);
    expect(said.at(-1)).toContain("that ends the 2 agent sessions open there");
    expect(said.at(-1)).toContain(T3_RUNS_ON);
    expect(restarts(m)).toBe(before);
    expect(instancesOn(m)).toBeUndefined();

    const agreed = await copyInRun(m, { ...fields, restart: "yes" });
    expect(agreed).toMatchObject({ code: 0 });
    expect(restarts(m)).toBe(before + 1);
    expect(instancesOn(m)).toHaveProperty(WORK.id);
  });

  test("goes on by itself with no session open", async () => {
    const { m } = await machineToCopyTo();
    openSessionsOn(m, 0);
    const before = restarts(m);

    expect(await copyInRun(m, { agents: "codex" })).toMatchObject({ code: 0 });
    expect(restarts(m)).toBe(before + 1);
  });

  test("leaves a newer T3 Code for later", async () => {
    const { m } = await machineToCopyTo();
    openSessionsOn(m, 2);
    m.latest = "0.9.0";
    const before = restarts(m);

    expect(await copyInRun(m, { tools: "rust" })).toMatchObject({ code: 0 });
    expect(restarts(m)).toBe(before);
  });
});

const runningT3 = (m: FakeMachine) => {
  write(
    path.join(m.home, ".t3/userdata/server-runtime.json"),
    JSON.stringify({ pid: process.pid, version: 1 })
  );
};

describe("a T3 Code that runs", () => {
  test("and saves what it read before, takes no account out for good", async () => {
    const { m } = await machineToCopyTo();
    runningT3(m);
    const file = t3SettingsFile(m);
    const old = readFileSync(file, "utf-8");
    const copying = copyOn(m, { accounts: accountsField(WORK) });

    await Effect.runPromise(
      waitFor(() =>
        readFileSync(file, "utf-8").includes(WORK.id) ? true : undefined
      )
    );

    writeFileSync(`${file}.t3`, old.replace("{", '{ "theirs": 1,'));
    await Bun.$`mv ${file}.t3 ${file}`.quiet();

    expect(await copying).toMatchObject({ code: 0 });
    expect(t3SettingsOn(m)).toMatchObject({
      providerInstances: { claudeAgent_work: bothAdded.claudeAgent_work },
      theirs: 1,
    });
  });
});

describe("a copy cut off anywhere", () => {
  const fields = { accounts: accountsField(WORK, TEAM) };

  test.each([
    { half: false, how: "kill" },
    { half: true, how: "kill" },
    { half: false, how: "fail" },
    { half: true, how: "fail" },
  ] as const)(
    "at any step, by %o, leaves settings T3 Code can read, and the same copy finishes the work",
    async ({ half, how }) => {
      const { m: whole } = await machineToCopyTo();
      const { steps } = await copyInTrouble(whole, fields);
      expect(steps[how]).toBeGreaterThan(4);

      const ends = await Promise.all(
        Array.from({ length: steps[how] }, async (_, i) => {
          const { m } = await machineToCopyTo();
          await copyInTrouble(m, fields, { at: i + 1, half, how });
          const cutOff = t3SettingsOn(m).linkedEnvironmentsEnabled;
          const { code } = await copyInTrouble(m, fields);

          return { code, cutOff, instances: instancesOn(m) };
        })
      );

      expect(ends).toEqual(
        ends.map(() => ({ code: 0, cutOff: true, instances: bothAdded }))
      );
    }
  );
});

describe("devbox copy run by hand", () => {
  test("says who runs it, and changes nothing", async () => {
    const { m, ups } = await machineToCopyTo();
    const before = readFileSync(t3SettingsFile(m), "utf-8");

    const ran = await Array.fromAsync(
      ["", "{}", "[]", '{"agents":"pick"}'],
      async (stdin) =>
        await devbox({ HOME: m.home }, ["copy"], { machine: m, stdin })
    );

    expect(ran.map(({ code }) => code)).toEqual([2, 2, 2, 2]);
    expect(
      ran.every(({ err }) => err.includes("the hub's page starts a copy"))
    ).toBe(true);

    expect(ups).toEqual([]);
    expect(readFileSync(t3SettingsFile(m), "utf-8")).toBe(before);
  });
});

test("on a --data of its own the accounts' folder is kept there, and a rebuilt home finds it again", async () => {
  const { m } = await machineToCopyTo();
  const data = path.join(m.base, "volume");
  expect(await upOn(m, ...ITS_OWN, "--data", data)).toMatchObject({ code: 0 });

  expect(await copyOn(m, { accounts: accountsField(WORK) })).toMatchObject({
    code: 0,
  });

  const kept = path.join(data, ".agent-accounts");
  const link = path.join(m.home, ".agent-accounts");
  expect(readlinkSync(link)).toBe(kept);
  expect(modeOf(path.join(kept, WORK.id))).toBe("700");

  rmSync(link);
  expect(await upOn(m, "--data", data)).toMatchObject({ code: 0 });
  expect(readlinkSync(link)).toBe(kept);
});
