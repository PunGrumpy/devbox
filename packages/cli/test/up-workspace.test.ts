import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { halfHere } from "@devbox/daemon/report.ts";
import { recordingExit } from "@devbox/machine/host.ts";
import { WorkspaceFrame } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import { makeMachine, ok, SELF } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, runWith, withT3 } from "./support/run.ts";

const KEY = "eN47Xx9wEgNy7CJFc9o3REKX-XBSbhtNPy5WCk-LSD8";
const HUB = "https://hub.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";
const OLD = "1".repeat(40);
const NEW = "2".repeat(40);
const AGENT = "devbox-workspace.service";
const SPOKE = "devbox-spoke.service";

const SPOKE_FLAGS = ["--spoke", `--trust=${KEY}`, "--hub-url", HUB];

const QUIET = [
  "--agents",
  "none",
  "--tools",
  "none",
  "--skills",
  "none",
  "--no-setup",
];

const env = (m: FakeMachine) => ({ HOME: m.home, PATH: "/usr/bin:/bin" });

const up = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox(env(m), ["up", ...withT3(args)], { machine: m });

const recordFile = (m: FakeMachine) =>
  path.join(m.home, ".config", "devbox", "machine.json");

const recorded = (m: FakeMachine) =>
  readJson(
    Schema.Struct({ up: Schema.Array(Schema.String) }),
    readFileSync(recordFile(m), "utf-8")
  ).up;

const unitFile = (m: FakeMachine, scope: "user" | "system", unit: string) =>
  scope === "user"
    ? path.join(m.home, ".config", "systemd", "user", unit)
    : path.join(m.etc, "systemd", "system", unit);

const startedFile = (m: FakeMachine) =>
  path.join(m.home, ".config", "devbox", "workspace-started");

const carry = (m: FakeMachine, user: string) => {
  mkdirSync(path.join(m.etc, "devbox"), { recursive: true });
  writeFileSync(path.join(m.etc, "devbox", "workspace"), `${user}\n`);
};

const restarted = (m: FakeMachine, from: number) =>
  m.calls
    .slice(from)
    .filter((argv) => argv.includes("restart"))
    .map((argv) => argv.at(-1));

const readOr = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : null;

const carriedSpoke = async (
  scope: "user" | "system",
  machine: Partial<FakeMachine> = {}
) => {
  const m = makeMachine({
    ...(scope === "user" ? { userBus: true } : { systemd: true, sudo: true }),
    ...machine,
  });

  const code = { tree: OLD };

  m.respond = (argv) =>
    argv[0] === "git" && argv[3] === "rev-parse" && argv[4] === "HEAD:packages"
      ? ok(`${code.tree}\n`)
      : undefined;

  const join = path.join(m.home, ".config", "devbox", "hub-join");
  mkdirSync(path.dirname(join), { recursive: true });
  writeFileSync(join, `${JOIN_TOKEN}\n`);
  const set = await up(m, ...SPOKE_FLAGS, ...QUIET);
  expect(set.code).toBe(0);
  carry(m, "agent");

  return { m, code };
};

const whatUpTouches = (m: FakeMachine) => ({
  record: readOr(recordFile(m)),
  agent: [
    readOr(unitFile(m, "user", AGENT)),
    readOr(unitFile(m, "system", AGENT)),
  ],
  spoke: [
    readOr(unitFile(m, "user", SPOKE)),
    readOr(unitFile(m, "system", SPOKE)),
  ],
  started: readOr(startedFile(m)),
  units: [...m.units.entries()].toSorted(([a], [b]) => a.localeCompare(b)),
});

const RUN_ID = "20261211T090000000Z-abcdef";

const runsDir = (m: FakeMachine) => path.join(m.home, ".devbox-logs", "runs");

const goingRun = (m: FakeMachine, pid: number, argv: readonly string[]) => {
  mkdirSync(runsDir(m), { recursive: true });
  writeFileSync(
    path.join(runsDir(m), `${RUN_ID}.json`),
    JSON.stringify({ what: "apply", startedAt: "2026-12-11T09:00:00Z" })
  );
  m.processes.push({
    pid,
    argv: recordingExit(argv, path.join(runsDir(m), `${RUN_ID}.exit`)),
  });
};

const parents = (
  m: FakeMachine,
  chain: readonly (readonly [number, number])[]
) => {
  for (const [pid, parent] of chain) {
    const dir = path.join(m.base, "proc", String(pid));
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, "stat"),
      `${pid} (bun) S ${parent} ${pid} ${pid} 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 100 0 0\n`
    );
  }
};

describe("devbox up on a machine devboxd carries for this user", () => {
  for (const scope of ["user", "system"] as const) {
    test(`writes and starts the workspace agent in ${scope} units, removes the spoke, and records the flags without it`, async () => {
      const { m } = await carriedSpoke(scope);
      const r = await up(m, ...recorded(m));
      expect(r.code).toBe(0);

      expect(r.err).toContain(
        "devboxd carries this machine, so devbox up leaves out --spoke, --trust and --hub-url, and records its flags without them"
      );
      expect(r.err).toContain(
        `enabled ${AGENT}, the workspace agent devboxd relays to`
      );
      expect(r.err).toContain(`removed ${SPOKE}`);

      const agent = readFileSync(unitFile(m, scope, AGENT), "utf-8");
      expect(agent).toContain(
        `ExecStart=${SELF.join(" ")} workspace --t3 ${m.home}/.local/bin/t3 --t3-port 3773 --t3-host 127.0.0.1\n`
      );
      expect(agent).toContain(`Environment=DEVBOX_REVISION=${OLD}\n`);
      expect(agent).toContain("KillMode=process\n");
      expect(agent.includes("User=agent\n")).toBe(scope === "system");
      expect(m.units.get(`${scope}:${AGENT}`)).toEqual({
        active: true,
        enabled: true,
      });
      expect(readFileSync(startedFile(m), "utf-8")).toBe(agent);

      expect(existsSync(unitFile(m, scope, SPOKE))).toBe(false);
      expect(m.units.get(`${scope}:${SPOKE}`)?.active).not.toBe(true);
      expect(recorded(m)).not.toContain("--spoke");
      expect(recorded(m).join(" ")).not.toContain("--trust");
      expect(recorded(m)).not.toContain("--hub-url");
    });
  }

  test("--no-spoke says that devboxd still answers its hub, since up cannot stop it", async () => {
    const { m } = await carriedSpoke("user");
    const r = await up(m, "--no-spoke", ...QUIET);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "devboxd carries this machine and goes on answering its hub. `sudo devboxd uninstall` takes it off"
    );
  });

  test("the agent's half lists its unit among the units devbox keeps running", async () => {
    const { m } = await carriedSpoke("user", { systemd: true });
    await up(m, ...recorded(m));

    const { value: line } = await runWith(
      m,
      halfHere({
        devbox: { version: "0.1.0", commit: null },
        home: m.home,
        t3: Option.some(path.join(m.home, ".local", "bin", "t3")),
        t3Host: "127.0.0.1",
        t3Port: 3773,
      })
    );

    const units = Option.match(line, {
      onNone: () => [],
      onSome: (text) =>
        Schema.decodeUnknownSync(WorkspaceFrame)(text).workspace.units ?? [],
    });

    expect(units).toContainEqual({
      unit: AGENT,
      active: "active",
      restarts: 0,
    });
    expect(units.map(({ unit }) => unit)).not.toContain(SPOKE);
  });

  test("a second run changes nothing", async () => {
    const { m } = await carriedSpoke("user");
    await up(m, ...recorded(m));
    const before = whatUpTouches(m);
    const from = m.calls.length;
    const again = await up(m, ...recorded(m));
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(restarted(m, from)).toEqual([]);
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("a run with the flags that still name the spoke, as devbox update gives it, changes nothing more", async () => {
    const { m } = await carriedSpoke("user");
    const withSpoke = recorded(m);
    await up(m, ...withSpoke);
    const before = whatUpTouches(m);
    const again = await up(m, ...withSpoke);
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("new devbox code restarts the agent and not T3 Code", async () => {
    const { m, code } = await carriedSpoke("user");
    await up(m, ...recorded(m));
    const t3Unit = readOr(unitFile(m, "user", "t3code.service"));
    code.tree = NEW;
    const from = m.calls.length;
    const updated = await up(m, ...recorded(m));
    expect(updated.code).toBe(0);
    expect(updated.err).toContain(
      `restarted ${AGENT}, because devbox was updated`
    );
    expect(updated.err).not.toContain("started T3 Code");
    expect(restarted(m, from)).toEqual([AGENT]);
    expect(readFileSync(unitFile(m, "user", AGENT), "utf-8")).toContain(
      `Environment=DEVBOX_REVISION=${NEW}\n`
    );
    expect(readOr(startedFile(m))).toBe(readOr(unitFile(m, "user", AGENT)));
    expect(readOr(unitFile(m, "user", "t3code.service"))).toBe(t3Unit);
  });

  test("an adopt after it restarts nothing", async () => {
    const { m } = await carriedSpoke("user");
    await up(m, ...recorded(m));
    const before = whatUpTouches(m);
    const from = m.calls.length;

    const adopted = await devbox(
      env(m),
      ["workspace", "adopt", "--hub", HUB, `--trust=${KEY}`],
      { machine: m }
    );

    expect(adopted.code).toBe(0);
    expect(restarted(m, from)).toEqual([]);
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("an up after adopt restarts nothing", async () => {
    const { m } = await carriedSpoke("user");

    const adopted = await devbox(
      env(m),
      ["workspace", "adopt", "--hub", HUB, `--trust=${KEY}`],
      { machine: m }
    );

    expect(adopted.code).toBe(0);
    const before = whatUpTouches(m);
    const from = m.calls.length;
    const again = await up(m, ...recorded(m));
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(restarted(m, from)).toEqual([]);
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("refuses --join, and changes nothing", async () => {
    const { m } = await carriedSpoke("user");
    const before = whatUpTouches(m);
    const r = await up(m, ...recorded(m), "--join", "made-up-join-code-4711");
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "devboxd carries this machine, so there is no spoke here to spend --join"
    );
    expect(m.requests).toEqual([]);
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("refuses DEVBOX_JOIN as it refuses --join", async () => {
    const { m } = await carriedSpoke("user");
    const before = whatUpTouches(m);

    const r = await devbox(
      { ...env(m), DEVBOX_JOIN: "made-up-join-code-4711" },
      ["up", ...recorded(m)],
      { machine: m }
    );

    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "devboxd carries this machine, so there is no spoke here to spend --join"
    );
    expect(m.requests).toEqual([]);
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("refuses while a run is going in the data folder the record names, whatever --data this run gives", async () => {
    const { m } = await carriedSpoke("user");
    goingRun(m, 4321, [...SELF, "up", ...recorded(m)]);
    const before = whatUpTouches(m);

    const flags = recorded(m);
    const at = flags.indexOf("--data");

    const r = await up(
      m,
      ...flags.slice(0, at),
      ...flags.slice(at + 2),
      "--data",
      path.join(m.home, "elsewhere")
    );

    expect(r.code).toBe(1);
    expect(r.err).toContain("is still going");
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("refuses while a run the spoke started is going, and changes nothing", async () => {
    const { m } = await carriedSpoke("user");
    goingRun(m, 4321, [...SELF, "up", ...recorded(m)]);
    const before = whatUpTouches(m);
    const r = await up(m, ...recorded(m));
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "devboxd carries this machine, and a run the spoke or the workspace agent started is still going"
    );
    expect(r.err).toContain("run devbox up again when the run ends");
    expect(whatUpTouches(m)).toEqual(before);
  });

  test("goes on when it is the run the spoke started", async () => {
    const { m } = await carriedSpoke("user");
    goingRun(m, 4321, [...SELF, "up", ...recorded(m)]);
    parents(m, [
      [m.pid, 4321],
      [4321, 1],
    ]);
    const r = await up(m, ...recorded(m));
    expect(r.code).toBe(0);
    expect(existsSync(unitFile(m, "user", AGENT))).toBe(true);
  });

  test("goes on when the run's devbox update started it", async () => {
    const { m } = await carriedSpoke("user");
    goingRun(m, 4321, [...SELF, "update"]);
    m.processes.push({ pid: 4400, argv: [...SELF, "update"] });
    parents(m, [
      [m.pid, 4400],
      [4400, 4321],
      [4321, 1],
    ]);
    const r = await up(m, ...recorded(m));
    expect(r.code).toBe(0);
    expect(existsSync(unitFile(m, "user", AGENT))).toBe(true);
  });

  test("refuses a run beside its own that is going", async () => {
    const { m } = await carriedSpoke("user");
    goingRun(m, 4321, [...SELF, "update"]);
    parents(m, [
      [m.pid, 4500],
      [4500, 1],
    ]);
    const r = await up(m, ...recorded(m));
    expect(r.code).toBe(1);
    expect(r.err).toContain("is still going");
  });
});

describe("devbox up on a machine with an agent that devboxd does not carry for this user", () => {
  for (const [name, change] of [
    ["once /etc/devbox/workspace is gone", "gone"],
    ["when /etc/devbox/workspace names another user", "other"],
  ] as const) {
    test(`leaves the agent's unit as it is ${name}, and says how to remove it`, async () => {
      const { m } = await carriedSpoke("user");
      await up(m, ...recorded(m));
      const agent = readOr(unitFile(m, "user", AGENT));

      if (change === "gone") {
        rmSync(path.join(m.etc, "devbox", "workspace"));
      } else {
        carry(m, "someone-else");
      }

      const r = await up(m, ...recorded(m));
      expect(r.code).toBe(0);
      expect(r.err).toContain(
        `devboxd does not carry this user here, so devbox up leaves ${AGENT} as it is. \`devbox workspace release\`, run as the user it runs as, removes it`
      );
      expect(readOr(unitFile(m, "user", AGENT))).toBe(agent);
      expect(m.units.get(`user:${AGENT}`)).toEqual({
        active: true,
        enabled: true,
      });
      expect(
        m.calls.some((argv) => argv.includes(AGENT) && argv.includes("disable"))
      ).toBe(false);
    });
  }
});
