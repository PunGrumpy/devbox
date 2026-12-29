import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { listsHere } from "@devbox/daemon/chosen.ts";
import { copyAskOf, copyInput } from "@devbox/daemon/copy.ts";
import type { AccountToAdd } from "@devbox/machine/accounts.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { refText } from "@devbox/machine/skill-refs.ts";
import { Effect, Result, Schema } from "effect";

import { makeMachine, SELF } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { inHubsRun } from "./hub-run.ts";
import { readJson } from "./json.ts";
import { devbox, devboxInTrouble, runWith } from "./run.ts";
import type { Trouble } from "./run.ts";
import { KEY } from "./spoke.ts";

export const WORK = {
  id: "claudeAgent_work",
  driver: "claudeAgent",
  name: "Work",
  color: "#2563eb",
} satisfies AccountToAdd;

export const TEAM = {
  id: "codex_team",
  driver: "codex",
  name: "Team",
} satisfies AccountToAdd;

const envOf = (m: FakeMachine) => ({ HOME: m.home, PATH: "/usr/bin:/bin" });

/** Runs `devbox up` on `m`, which a trusted hub reaches through its spoke. */
export const upOn = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox(
    envOf(m),
    ["up", "--name", "edge-7", "--spoke", `--trust=${KEY}`, ...args],
    { machine: m }
  );

/** What `machineToCopyTo` sets a machine up with, unless told otherwise. */
export const ITS_OWN = [
  "--agents",
  "claude",
  "--apps",
  "t3,herdr",
  "--tools",
  "go",
  "--skills",
  "acme/skills@one",
] as const;

/**
 * A machine `devbox up` set up with `args`, which runs every `devbox up` that `devbox copy` starts
 * there. Those runs are in `ups`, by their flags, and what each printed is in `said`.
 */
export const machineToCopyTo = async (
  args: readonly string[] = ITS_OWN,
  over: Parameters<typeof makeMachine>[0] = {}
) => {
  const m = makeMachine({
    userBus: true,
    repos: new Map([["acme/skills", ["one", "two"]]]),
    ...over,
  });

  const ups: (readonly string[])[] = [];
  const said: string[] = [];

  m.respondLater = (argv) => {
    if (argv[0] !== SELF[0] || argv[2] !== "up") {
      return;
    }

    ups.push(argv.slice(3));

    return Effect.promise(async () => {
      const { code, err, out } = await devbox(envOf(m), argv.slice(2), {
        machine: m,
      });

      said.push(err);

      return { code, stderr: err, stdout: out };
    });
  };

  const first = await upOn(m, ...args);

  if (first.code !== 0) {
    throw new Error(first.err);
  }

  return { m, said, ups };
};

/** What `devbox copy` reads when a hub asks for `fields`. */
export const inputOf = (fields: Fields) =>
  copyInput(Result.getOrThrow(copyAskOf(fields)));

/** Runs `devbox copy` on `m` as the spoke does once a hub asked for `fields`. */
export const copyOn = async (m: FakeMachine, fields: Fields) =>
  await devbox(envOf(m), ["copy"], { machine: m, stdin: inputOf(fields) });

/** `copyOn` as a run a hub started, which `devbox up` tells from a person's. */
export const copyInRun = async (m: FakeMachine, fields: Fields) => {
  m.detached.push({
    argv: [...SELF, "copy"],
    env: {},
    exit: path.join(m.home, ".devbox-logs/runs/r1.exit"),
    input: inputOf(fields),
    log: path.join(m.home, ".devbox-logs/runs/r1.log"),
    pid: 4242,
  });
  mkdirSync(path.join(m.home, ".devbox-logs/runs"), { recursive: true });
  await Bun.write(path.join(m.home, ".devbox-logs/runs/r1.json"), "{}");

  return await inHubsRun(m, async () => await copyOn(m, fields));
};

/** Runs `devbox copy` on `m` with one thing going wrong, on a clock that waits for nothing. */
export const copyInTrouble = async (
  m: FakeMachine,
  fields: Fields,
  trouble?: Trouble
) => await devboxInTrouble(m, envOf(m), ["copy"], trouble, inputOf(fields));

export const accountsField = (...accounts: readonly AccountToAdd[]) =>
  JSON.stringify(accounts);

export const t3SettingsFile = (m: FakeMachine) =>
  path.join(m.home, ".t3/userdata/settings.json");

const T3Settings = Schema.Record(Schema.String, Schema.Json);

export const t3SettingsOn = (m: FakeMachine) =>
  readJson(T3Settings, readFileSync(t3SettingsFile(m), "utf-8"));

export const homeOn = (m: FakeMachine, id: string) =>
  path.join(m.home, ".agent-accounts", id);

export const modeOf = (file: string) =>
  existsSync(file) ? (statSync(file).mode % 0o1000).toString(8) : null;

/** The agents, apps, tools and skills `m` has chosen. */
export const listsOn = async (m: FakeMachine) => {
  const { value } = await runWith(m, listsHere(m.home));

  return {
    agents: value.agents.map(String),
    apps: value.apps.map(String),
    skills: value.skills.map(refText),
    tools: value.tools.map(String),
  };
};

/** Opens `n` agent sessions in the T3 Code on `m`. */
export const openSessionsOn = (m: FakeMachine, n: number) => {
  const file = path.join(m.home, ".t3/userdata/statev2.sqlite");
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.run(
    "CREATE TABLE IF NOT EXISTS orchestration_v2_projection_provider_sessions (status TEXT)"
  );
  db.run("DELETE FROM orchestration_v2_projection_provider_sessions");

  for (let i = 0; i < n; i += 1) {
    db.run(
      "INSERT INTO orchestration_v2_projection_provider_sessions VALUES ('running')"
    );
  }

  db.close();
};
