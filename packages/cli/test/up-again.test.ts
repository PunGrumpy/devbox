import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { inHubsRun } from "./support/hub-run.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox } from "./support/run.ts";

const KEY = publicKeyOf(dashedHubKey());
const OTHER_KEY = "A".repeat(43);

const EVERYTHING = [
  "--name",
  "edge-7",
  "--agents",
  "claude,codex",
  "--apps",
  "t3,herdr",
  "--tools",
  "go,rust",
  "--skills",
  "acme/skills@one",
] as const;

const THE_PAGES_COMMAND = [
  "--name",
  "edge-7",
  "--agents",
  "claude",
  "--apps",
  "rex",
  "--tools",
  "none",
  "--skills",
  "none",
  "--spoke",
  `--trust=${KEY}`,
] as const;

const on = async (
  m: FakeMachine,
  args: readonly string[],
  answers?: readonly string[]
) =>
  await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["up", ...args], {
    answers,
    machine: m,
  });

const fresh = () =>
  makeMachine({
    userBus: true,
    repos: new Map([["acme/skills", ["one", "two"]]]),
  });

const openSessions = (m: FakeMachine, dir = path.join(m.home, ".t3")) => {
  const file = path.join(dir, "userdata/statev2.sqlite");
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.run(
    "CREATE TABLE orchestration_v2_projection_provider_sessions (status TEXT)"
  );
  db.run(
    "INSERT INTO orchestration_v2_projection_provider_sessions VALUES ('ready'), ('running'), ('stopped')"
  );
  db.close();
};

const setUp = async (...more: readonly string[]) => {
  const m = fresh();
  const first = await on(m, [...EVERYTHING, ...more]);
  expect(first.code).toBe(0);

  return m;
};

const inConfig = (dir: string, name: string) =>
  path.join(dir, ".config/devbox", name);

const readConfig = (m: FakeMachine, name: string) =>
  readFileSync(inConfig(m.home, name), "utf-8");

const listsIn = (dir: string) =>
  ["agents", "apps", "tools", "skills"].map((name) =>
    readFileSync(inConfig(dir, `${name}.json`), "utf-8")
  );

const saved = (m: FakeMachine) =>
  ["agents", "apps", "tools", "skills", "machine"].map((name) =>
    readConfig(m, `${name}.json`)
  );

const upFlagsOf = (m: FakeMachine) =>
  readJson(
    Schema.Struct({ up: Schema.Array(Schema.String) }),
    readConfig(m, "machine.json")
  ).up;

const CHANGES =
  /(?:^(?:tee|<detached>|<stop>|npm (?:install|rm)))|(?:\b(?:restart|disable|enable|stop)\b)/u;

const changesSince = (m: FakeMachine, from: number) =>
  m.calls
    .slice(from)
    .map((argv) => argv.join(" "))
    .filter((line) => CHANGES.test(line));

const t3Runs = (m: FakeMachine) =>
  m.units.get("user:t3code.service")?.active === true;

const restartsSince = (m: FakeMachine, from: number) =>
  m.calls
    .slice(from)
    .filter((argv) => argv.join(" ").endsWith("restart t3code.service")).length;

describe("a list that leaves out what the machine has", () => {
  test("without a terminal devbox up stops, changes nothing and gives both ways to go on", async () => {
    const m = await setUp();
    const [before, from] = [saved(m), m.calls.length];
    const r = await on(m, ["--apps", "rex"]);

    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain(
      "this run would take T3 Code and herdr off this machine, and there is no terminal to ask on. Nothing changed"
    );
    expect(r.err).toContain("pass --apps rex,t3,herdr");
    expect(r.err).toContain("add --remove t3,herdr");
    expect(r.err).toContain("that ends every agent session here");
    expect(saved(m)).toEqual(before);
    expect(changesSince(m, from)).toEqual([]);
  });

  test("the command its hint gives keeps everything and adds the rest", async () => {
    const m = await setUp();
    const r = await on(m, ["--apps", "t3,rex,herdr"]);
    expect(r.code).toBe(0);
    expect(JSON.parse(readConfig(m, "apps.json"))).toEqual({
      apps: ["t3", "rex", "herdr"],
    });
    expect(t3Runs(m)).toBe(true);
  });

  test("on a terminal it asks, and no changes nothing", async () => {
    const m = await setUp();
    const [before, from] = [saved(m), m.calls.length];
    const r = await on(m, ["--apps", "rex"], ["n"]);

    expect(r.code).toBe(1);
    expect(r.err).toContain("Take off T3 Code and herdr? (y/N)");
    expect(saved(m)).toEqual(before);
    expect(changesSince(m, from)).toEqual([]);
  });

  test("on a terminal it asks once, and yes takes them off", async () => {
    const m = await setUp();
    openSessions(m);
    const r = await on(m, ["--apps", "rex"], ["y"]);
    expect(r.code).toBe(0);
    expect(r.err.match(/\(y\/N\)/gu)).toHaveLength(1);
    expect(t3Runs(m)).toBe(false);
  });

  test("a list that only adds asks nothing", async () => {
    const m = await setUp();
    const r = await on(m, ["--tools", "go,rust,node"]);
    expect(r.code).toBe(0);
  });

  test("a fresh machine is asked nothing", async () => {
    const r = await on(fresh(), THE_PAGES_COMMAND);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("left out what this machine has");
  });

  test("the hub's New machine command names every list at once, and stops for all of them", async () => {
    const m = await setUp();
    openSessions(m);
    const [before, from] = [saved(m), m.calls.length];
    const r = await on(m, [...THE_PAGES_COMMAND]);

    expect(r.code).toBe(2);
    expect(r.err).toContain(
      "take Codex, T3 Code, herdr, Go, Rust and acme/skills@one off"
    );
    expect(r.err).toContain("--remove codex,t3,herdr,go,rust,acme/skills@one");
    expect(saved(m)).toEqual(before);
    expect(changesSince(m, from)).toEqual([]);
    expect(t3Runs(m)).toBe(true);
  });
});

describe("--remove", () => {
  test("takes one thing off, keeps the rest, and can run again", async () => {
    const m = await setUp();
    const r = await on(m, ["--remove", "herdr,go"]);
    expect(r.code).toBe(0);
    expect(JSON.parse(readConfig(m, "apps.json"))).toEqual({ apps: ["t3"] });
    expect(JSON.parse(readConfig(m, "tools.json"))).toEqual({
      tools: ["rust"],
    });
    expect(JSON.parse(readConfig(m, "agents.json"))).toEqual({
      agents: ["claude", "codex"],
    });

    const again = await on(m, ["--remove", "herdr,go"]);
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
  });

  test("takes T3 Code off with sessions open, since it was named", async () => {
    const m = await setUp();
    openSessions(m);
    const r = await on(m, ["--remove", "t3"]);
    expect(r.code).toBe(0);
    expect(t3Runs(m)).toBe(false);
  });

  test.each([
    [["--remove", "herder"], "--remove names herder, which is no agent"],
    [["--remove", "herdr,"], "--remove has an empty name in it"],
    [
      ["--apps", "t3,herdr", "--remove", "herdr"],
      "--apps names herdr, and --remove takes it off",
    ],
  ])("%p is refused before anything runs", async (args, why) => {
    const m = await setUp();
    const from = m.calls.length;
    const r = await on(m, args);
    expect(r.code).toBe(2);
    expect(r.err).toContain(why);
    expect(changesSince(m, from)).toEqual([]);
  });
});

describe("a flag left out", () => {
  test("keeps what the last devbox up set, and the run says so", async () => {
    const m = await setUp(
      "--spoke",
      `--trust=${KEY}`,
      "--port",
      "4000",
      "--public-url",
      "https://edge.example.com",
      "--host",
      "127.0.0.1"
    );

    const before = upFlagsOf(m);
    const r = await on(m, ["--tools", "go,rust,node"]);

    expect(r.code).toBe(0);
    expect(upFlagsOf(m)).toEqual(before);
    expect(r.err).toContain(
      "kept from the last devbox up: --spoke --port 4000 --host 127.0.0.1 --public-url https://edge.example.com"
    );
    expect(m.units.get("user:devbox-spoke.service")?.active).toBe(true);
  });

  test("each one goes off by name", async () => {
    const m = await setUp(
      "--spoke",
      `--trust=${KEY}`,
      "--public-url",
      "https://edge.example.com",
      "--port",
      "4000"
    );

    const r = await on(m, [
      "--no-spoke",
      "--public-url",
      "none",
      "--port",
      "3773",
    ]);

    expect(r.code).toBe(0);
    const flags = upFlagsOf(m).join(" ");

    for (const gone of ["--spoke", "--trust", "--public-url", "4000"]) {
      expect(flags).not.toContain(gone);
    }
  });

  test("a hub that is trusted next adds its key to the one before", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    await on(m, ["--spoke", `--trust=${OTHER_KEY}`]);
    const flags = upFlagsOf(m);
    expect(flags).toContain(`--trust=${KEY}`);
    expect(flags).toContain(`--trust=${OTHER_KEY}`);
  });

  test("the base dir and the workspace follow a new --data", async () => {
    const m = await setUp();
    const data = path.join(m.base, "volume");
    const r = await on(m, ["--data", data]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(`base dir    ${data}/.t3`);
    expect(r.err).toContain(`workspace   ${data}`);
  });

  test("the lists come along to a new --data, whatever it holds, and stay there", async () => {
    const m = await setUp();
    const data = path.join(m.base, "volume");
    const before = listsIn(m.home);
    mkdirSync(path.dirname(inConfig(data, "apps.json")), { recursive: true });
    writeFileSync(inConfig(data, "apps.json"), '{"apps": ["rex"]}');

    const moved = await on(m, ["--data", data]);
    expect(moved.code).toBe(0);
    expect(moved.err).toContain("apps        t3, herdr (saved)");
    expect(listsIn(data)).toEqual(before);

    const later = await on(m, []);
    expect(later.err).toContain("apps        t3, herdr (saved)");
    expect(listsIn(data)).toEqual(before);
  });

  test("a list named with a new --data still asks for what it leaves out", async () => {
    const m = await setUp();
    const data = path.join(m.base, "volume");
    const r = await on(m, ["--data", data, "--apps", "rex"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("take T3 Code and herdr off");
  });
});

describe("agent sessions that are open", () => {
  test("a newer T3 Code waits for them, and --restart installs it", async () => {
    const m = await setUp();
    openSessions(m);
    m.latest = "0.9.0";
    const from = m.calls.length;
    const r = await on(m, []);

    expect(r.code).toBe(0);
    expect(r.err).toContain("skipped T3 Code 0.9.0");
    expect(restartsSince(m, from)).toBe(0);

    const told = await on(m, ["--restart"]);
    expect(told.err).toContain("t3 0.2.0 -> 0.9.0");
    expect(restartsSince(m, from)).toBe(1);
  });

  test("a restart this run needs stops it without a terminal", async () => {
    const m = await setUp();
    openSessions(m);
    const from = m.calls.length;
    const r = await on(m, ["--port", "4000"]);

    expect(r.code).toBe(2);
    expect(r.err).toContain("that ends the 2 agent sessions open there");
    expect(r.err).toContain("add --restart to go on all the same");
    expect(restartsSince(m, from)).toBe(0);
    expect(t3Runs(m)).toBe(true);
  });

  test.each(["--data", "--base-dir"])(
    "%s to a new directory counts the ones in the old one",
    async (flag) => {
      const m = await setUp();
      openSessions(m);
      const from = m.calls.length;

      const r = await on(m, [
        flag,
        path.join(m.base, "new"),
        "--apps",
        "t3,herdr",
      ]);

      expect(r.code).toBe(2);
      expect(r.err).toContain("that ends the 2 agent sessions open there");
      expect(restartsSince(m, from)).toBe(0);
      expect(t3Runs(m)).toBe(true);
    }
  );

  test("--base-dir to a new directory asks for a detached T3 Code as well", async () => {
    const m = await setUp("--supervisor", "detached");
    openSessions(m);

    const args = ["--base-dir", path.join(m.base, "new")];
    const served = m.detached.length;
    const r = await on(m, args);
    expect(r.code).toBe(2);
    expect(r.err).toContain("that ends the 2 agent sessions open there");
    expect(m.detached).toHaveLength(served);
  });

  test.each([
    ["n", 1, 0],
    ["y", 0, 1],
  ])(
    "on a terminal it asks, and %p is what it does",
    async (answer, code, n) => {
      const m = await setUp();
      openSessions(m);
      const from = m.calls.length;
      const r = await on(m, ["--port", "4000"], [answer]);
      expect(r.code).toBe(code);
      expect(r.err).toContain("Go on? (y/N)");
      expect(restartsSince(m, from)).toBe(n);
    }
  );

  test("with none open it restarts and asks nothing", async () => {
    const m = await setUp();
    const from = m.calls.length;
    const r = await on(m, ["--port", "4000"]);
    expect(r.code).toBe(0);
    expect(restartsSince(m, from)).toBe(1);
  });
});

describe("what still answers once a hub is left", () => {
  test("--hub-url none says that the spoke and the keys it trusts stay", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    const r = await on(m, ["--hub-url", "none"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "devbox spoke still answers on port 3782, and the hubs whose keys it trusts can still change this machine"
    );

    const off = await on(m, ["--no-spoke"]);
    expect(off.err).not.toContain("still answers");
    expect(m.units.get("user:devbox-spoke.service")?.active).toBe(false);
  });
});

test("a run a hub started does as its flags say, since somebody clicked and was told", async () => {
  const m = await setUp("--spoke", `--trust=${KEY}`);
  openSessions(m);
  const runs = path.join(m.home, ".devbox-logs/runs");
  const exit = path.join(runs, "r1.exit");
  mkdirSync(runs, { recursive: true });
  writeFileSync(path.join(runs, "r1.json"), "{}");
  m.detached.push({
    exit,
    pid: 5000,
    argv: ["devbox", "up"],
    env: {},
    log: "",
    input: "",
  });

  const r = await inHubsRun(m, async () => await on(m, [...THE_PAGES_COMMAND]));
  expect(r.code).toBe(0);
  expect(t3Runs(m)).toBe(false);
  expect(existsSync(path.join(m.home, ".local/bin/herdr"))).toBe(false);

  const after = await on(m, ["--apps", "none"]);
  expect(after.code).toBe(2);
});
