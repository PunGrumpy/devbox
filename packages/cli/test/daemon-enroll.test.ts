import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { dropTrust } from "@devbox/daemon/join.ts";
import { aloneWithSettings } from "@devbox/daemon/settings.ts";
import { DaemonConfig } from "@devbox/machine/daemon-config.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { AGENT_PROTOCOL } from "@devbox/machine/workspace.ts";
import { Effect, Option, Schema } from "effect";

import {
  enrollCommand,
  enrollToTrust,
} from "../../../apps/hub/lib/commands.ts";
import type { Json } from "./support/agent.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { PASSWD, writeRoot } from "./support/proc.ts";
import {
  devboxd,
  devboxdKilledAt,
  devboxdOnTestClock,
  runWith,
} from "./support/run.ts";

const HUB = "https://hub.example.com";
const OTHER_HUB = "https://other.example.com";
const CODE = "made-up-join-code-4f2a9c";
const TOKEN = "made-up-join-token-0123456789";
const KEY = publicKeyOf(dashedHubKey());
const OTHER = publicKeyOf(generateKeyPairSync("ed25519").privateKey);
const UNIT = "system:devboxd.service";

interface Places {
  readonly etc: string;
  readonly state: string;
  readonly unit: string;
  readonly settings: string;
  readonly token: string;
  readonly log: string;
  readonly binary: string;
}

const placesOf = (m: FakeMachine) => {
  const etc = path.join(m.base, "etc", "devbox");
  const state = path.join(m.base, "var", "lib", "devbox");

  return {
    etc,
    state,
    unit: path.join(m.etc, "systemd", "system", "devboxd.service"),
    settings: path.join(etc, "daemon.json"),
    token: path.join(state, "hub-join"),
    log: path.join(m.base, "var", "log", "devbox"),
    binary: path.join(m.base, "usr", "local", "bin", "devboxd"),
  } satisfies Places;
};

const rootMachine = (overrides: Partial<FakeMachine> = {}) => {
  const m = makeMachine({ uid: 0, systemd: true, ...overrides });
  const places = placesOf(m);
  writeRoot(m, "usr/local/bin/devboxd", "a made-up compiled devboxd\n");
  m.self = [places.binary];
  m.answer = (url) =>
    url === `${HUB}/api/enroll/take`
      ? {
          status: 200,
          body: JSON.stringify({ name: "edge-7", token: TOKEN }),
        }
      : undefined;

  return { m, places };
};

const enrollArgs = (places: Places, ...more: readonly string[]) => [
  "enroll",
  "--hub",
  HUB,
  "--etc",
  places.etc,
  "--state",
  places.state,
  ...more,
];

const uninstallArgs = (places: Places) => [
  "uninstall",
  "--etc",
  places.etc,
  "--state",
  places.state,
];

const modeOf = (file: string) => statSync(file).mode & 0o777;

const systemctlCalls = (m: FakeMachine) =>
  m.calls
    .filter(([command]) => command === "systemctl")
    .map((argv) => argv.slice(1).join(" "));

const written = (places: Places) =>
  [places.unit, places.settings, places.token].map((file) =>
    readFileSync(file, "utf-8")
  );

const settingsOf = (places: Places) =>
  readJson(DaemonConfig, readFileSync(places.settings, "utf-8"));

const enrolled = async (more: readonly string[] = []) => {
  const machine = rootMachine();

  const ran = await devboxd(machine.m, enrollArgs(machine.places, ...more), {
    DEVBOX_JOIN: CODE,
  });

  expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });

  return { ...machine, ran };
};

describe("devboxd enroll", () => {
  test("installs devboxd.service to run as root, from its own binary, with no User= line", async () => {
    const { m, places } = await enrolled();

    expect(readFileSync(places.unit, "utf-8")).toBe(
      [
        "[Unit]",
        "Description=devboxd, which reports this machine to a devbox hub",
        "After=network-online.target",
        "Wants=network-online.target",
        "",
        "[Service]",
        "Type=simple",
        `ExecStart=${places.binary} run --etc ${places.etc} --state ${places.state}`,
        "SuccessExitStatus=130",
        "Restart=always",
        "RestartSec=5",
        "",
        "[Install]",
        "WantedBy=multi-user.target",
        "",
      ].join("\n")
    );
    expect(readFileSync(places.unit, "utf-8")).not.toContain("User=");
    expect(m.units.get(UNIT)).toEqual({ active: true, enabled: true });
    expect(systemctlCalls(m)).toEqual([
      "daemon-reload",
      "is-enabled devboxd.service",
      "enable devboxd.service",
      "is-active devboxd.service",
      "start devboxd.service",
    ]);
  });

  test("makes the action log's directory, only root opens, before a hub can ask for any op", async () => {
    const { places } = await enrolled();

    expect(statSync(places.log).isDirectory()).toBe(true);
    expect(modeOf(places.log)).toBe(0o700);
  });

  test("trades the code for a token, and writes the settings, each readable by root alone", async () => {
    const { m, places, ran } = await enrolled([
      `--trust=${KEY}`,
      "--name",
      "edge-7",
    ]);

    expect(m.requests.map(({ url, body }) => [url, body])).toEqual([
      [`${HUB}/api/enroll/take`, JSON.stringify({ code: CODE })],
    ]);
    expect(readFileSync(places.token, "utf-8")).toBe(TOKEN);
    expect(JSON.parse(readFileSync(places.settings, "utf-8"))).toEqual({
      hubUrl: HUB,
      trust: [KEY],
      workspace: null,
      ops: [],
      name: "edge-7",
    });
    expect(modeOf(places.token)).toBe(0o600);
    expect(modeOf(places.state)).toBe(0o700);
    expect(modeOf(places.settings)).toBe(0o600);
    expect(modeOf(places.unit)).toBe(0o644);
    expect(ran.err).toContain(
      `started devboxd.service, reporting this machine to ${HUB} as root`
    );
  });

  test("names no workspace, in a daemon.json a devboxd from before workspaces reads", async () => {
    const BeforeWorkspaces = Schema.Struct({
      hubUrl: Schema.String,
      trust: Schema.Array(Schema.String),
      workspace: Schema.Null,
      ops: Schema.Array(Schema.String),
      name: Schema.optional(Schema.String),
    });

    const { places } = await enrolled([`--trust=${KEY}`, "--ops", "journal"]);
    const text = readFileSync(places.settings, "utf-8");

    expect(readJson(BeforeWorkspaces, text)).toEqual({
      hubUrl: HUB,
      trust: [KEY],
      workspace: null,
      ops: ["journal"],
    });
    expect(readJson(DaemonConfig, text).workspace).toBeNull();
  });

  test("with --ops, writes the ops it names, each once, for a trusted hub to ask root for", async () => {
    const { places } = await enrolled([
      `--trust=${KEY}`,
      "--ops",
      "restart-unit,journal,restart-unit",
    ]);

    expect(JSON.parse(readFileSync(places.settings, "utf-8"))).toMatchObject({
      trust: [KEY],
      ops: ["restart-unit", "journal"],
    });
  });

  test("with an op it does not know, refuses naming the ops it does, spends no code, and writes nothing", async () => {
    const { m, places } = rootMachine();

    const { code, err } = await devboxd(
      m,
      enrollArgs(places, "--ops", "journal,nonsense"),
      { DEVBOX_JOIN: CODE }
    );

    expect(code).toBe(1);
    expect(err).toBe(
      'Error: --ops names "nonsense", which is not an op devboxd does\n> name any of restart-unit, reboot, updates, journal, project, remove-project, deploy, project-log, project-secret, backup-project, database, backup-database, remove-database, connections, workspace, with a comma between, or none alone\n'
    );
    expect(m.requests).toEqual([]);
    expect(existsSync(places.state)).toBe(false);
    expect(existsSync(places.etc)).toBe(false);
    expect(existsSync(places.unit)).toBe(false);
  });

  test.each([
    { name: "edge-7\u001B[2J\nroot trusts this hub", token: TOKEN },
    { name: "edge-7", token: `${TOKEN}\nsecond line` },
    { name: "edge-7", token: "" },
    { name: "edge-7", token: "x".repeat(100_000) },
  ])(
    "takes no name or token from a hub that is not one short word, and says and keeps none of it",
    async (joined) => {
      const { m, places } = rootMachine();
      m.answer = () => ({ status: 200, body: JSON.stringify(joined) });

      const { code, err } = await devboxd(m, enrollArgs(places), {
        DEVBOX_JOIN: CODE,
      });

      expect({ code, err }).toEqual({
        code: 1,
        err: `Error: the hub at ${HUB} answered 200 and gave no join token\n`,
      });
      expect(existsSync(places.token)).toBe(false);
      expect(existsSync(places.settings)).toBe(false);
    }
  );

  test("never writes or says the join code, and never says the token", async () => {
    const { places, ran } = await enrolled();
    const [unit = "", settings = ""] = written(places);

    for (const text of [unit, settings, ran.out, ran.err]) {
      expect(text).not.toContain(CODE);
      expect(text).not.toContain(TOKEN);
    }
  });

  test("takes no --join, so the code is on no command line, and spends none and writes nothing given one", async () => {
    const { m, places } = rootMachine();

    const ran = await Promise.all(
      [["--join", CODE], [`--join=${CODE}`]].map(
        async (join) => await devboxd(m, enrollArgs(places, ...join))
      )
    );

    expect(ran.map(({ code }) => code)).toEqual([2, 2]);
    expect(m.requests).toEqual([]);
    expect(existsSync(places.state)).toBe(false);
    expect(existsSync(places.unit)).toBe(false);
  });

  test("run again with the same settings, keeps the token, and changes and restarts nothing", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const before = written(places);

    const mtimes = [places.unit, places.settings, places.token].map(
      (file) => statSync(file).mtimeMs
    );

    m.calls.length = 0;

    const again = await devboxd(m, enrollArgs(places, `--trust=${KEY}`));

    expect(again.code).toBe(0);
    expect(written(places)).toEqual(before);
    expect(
      [places.unit, places.settings, places.token].map(
        (file) => statSync(file).mtimeMs
      )
    ).toEqual(mtimes);
    expect(systemctlCalls(m)).toEqual([
      "is-enabled devboxd.service",
      "is-active devboxd.service",
    ]);
    expect(m.requests).toHaveLength(1);
    expect(again.err).toContain(
      "devboxd.service already runs with these settings"
    );
  });

  test("run again with other settings, restarts the unit that runs", async () => {
    const { m, places } = await enrolled();
    m.calls.length = 0;

    const again = await devboxd(m, enrollArgs(places, `--trust=${KEY}`));

    expect(again.code).toBe(0);
    expect(systemctlCalls(m)).toEqual([
      "is-enabled devboxd.service",
      "is-active devboxd.service",
      "restart devboxd.service",
    ]);
    expect(
      readJson(DaemonConfig, readFileSync(places.settings, "utf-8")).trust
    ).toEqual([KEY]);
  });

  test("run again without --trust, --ops or --name, keeps what daemon.json holds for this hub, says so, and restarts nothing", async () => {
    const { m, places } = await enrolled([
      `--trust=${KEY}`,
      `--trust=${OTHER}`,
      "--ops",
      "project,journal",
      "--name",
      "edge-7",
    ]);

    const before = written(places);
    m.calls.length = 0;

    const again = await devboxd(m, enrollArgs(places));

    expect(again.code).toBe(0);
    expect(written(places)).toEqual(before);
    expect(again.err).toContain(
      `kept from ${places.settings}, since this run does not say otherwise: --trust=${KEY} --trust=${OTHER} --ops project,journal --name edge-7`
    );
    expect(systemctlCalls(m)).not.toContain("restart devboxd.service");
  });

  test("run again with other flags, takes each it is given, and says which key and ops this machine loses", async () => {
    const { m, places } = await enrolled([
      `--trust=${KEY}`,
      "--ops",
      "project,journal",
    ]);

    const again = await devboxd(
      m,
      enrollArgs(places, `--trust=${OTHER}`, "--ops", "journal,reboot")
    );

    expect(again.code).toBe(0);
    expect(settingsOf(places)).toMatchObject({
      trust: [OTHER],
      ops: ["journal", "reboot"],
    });
    expect(again.err).toContain(
      `${places.settings} trusted the hub key ${KEY}, allowed project, and no longer does`
    );
  });

  test("with --trust none and --ops none, trusts no key and allows no op, and refuses none beside a key", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`, "--ops", "reboot"]);
    const before = written(places);

    const both = await devboxd(
      m,
      enrollArgs(places, "--trust=none", `--trust=${KEY}`)
    );

    expect(both.code).toBe(1);
    expect(written(places)).toEqual(before);

    const again = await devboxd(
      m,
      enrollArgs(places, "--trust=none", "--ops=none")
    );

    expect(again.code).toBe(0);
    expect(settingsOf(places)).toMatchObject({ trust: [], ops: [] });
  });

  test("with an empty --ops, as the page's join command gives when it allows none, takes away the ones it had", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`, "--ops", "reboot"]);

    const again = await devboxd(
      m,
      enrollArgs(places, `--trust=${KEY}`, "--ops=")
    );

    expect(again.code).toBe(0);
    expect(settingsOf(places)).toMatchObject({ trust: [KEY], ops: [] });
    expect(again.err).toContain("allowed reboot, and no longer does");
  });

  test("with a new key alone and no --ops, gives that key none of the last one's ops, and says so", async () => {
    const { m, places } = await enrolled([
      `--trust=${KEY}`,
      "--ops",
      "project,reboot",
    ]);

    const again = await devboxd(m, enrollArgs(places, `--trust=${OTHER}`));

    expect(again.code).toBe(0);
    expect(settingsOf(places)).toMatchObject({ trust: [OTHER], ops: [] });
    expect(again.err).toContain("allowed project, reboot, and no longer does");
    expect(again.err).toContain("add --ops project,reboot");
  });

  test("with a new key beside the last one and no --ops, keeps the ops", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`, "--ops", "reboot"]);

    const again = await devboxd(
      m,
      enrollArgs(places, `--trust=${OTHER}`, `--trust=${KEY}`)
    );

    expect(again.code).toBe(0);
    expect(settingsOf(places)).toMatchObject({
      trust: [OTHER, KEY],
      ops: ["reboot"],
    });
    expect(again.err).not.toContain("no longer does");
  });

  test("with a key trusted again after none was, gives it none of the ops from before", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`, "--ops", "reboot"]);

    await devboxd(m, enrollArgs(places, "--trust=none"));
    const again = await devboxd(m, enrollArgs(places, `--trust=${OTHER}`));

    expect(again.code).toBe(0);
    expect(settingsOf(places)).toMatchObject({ trust: [OTHER], ops: [] });
  });

  test("for another hub, gives it no key, op or name the last hub had, and says so", async () => {
    const { m, places } = await enrolled([
      `--trust=${KEY}`,
      "--ops",
      "project,reboot",
      "--name",
      "edge-7",
    ]);

    m.answer = () => ({
      status: 200,
      body: JSON.stringify({ name: "edge-7", token: `${TOKEN}-2` }),
    });

    const moved = await devboxd(
      m,
      [...enrollArgs(places), "--hub", OTHER_HUB].toSpliced(1, 2),
      { DEVBOX_JOIN: `${CODE}-2` }
    );

    expect(moved.code).toBe(0);
    expect(settingsOf(places)).toEqual({
      hubUrl: OTHER_HUB,
      trust: [],
      workspace: null,
      ops: [],
    });
    expect(moved.err).toContain(
      `${places.settings} trusted the hub key ${KEY}, allowed project, reboot, named this machine edge-7, and no longer does`
    );
  });

  test.each(["", '{ "hubUrl": "https://hub.example.com", "trust": [', "{}"])(
    "over a daemon.json that holds %j, refuses, spends no code, and leaves it as it was",
    async (text) => {
      const { m, places } = await enrolled([`--trust=${KEY}`]);
      writeFileSync(places.settings, text);

      const again = await devboxd(m, enrollArgs(places), {
        DEVBOX_JOIN: `${CODE}-2`,
      });

      expect(again.code).toBe(1);
      expect(again.err).toContain(
        "so this run cannot tell which keys and ops to keep"
      );
      expect(m.requests).toHaveLength(1);
      expect(readFileSync(places.settings, "utf-8")).toBe(text);
    }
  );

  test("run again over a unit an older devboxd wrote, which counted a clean stop as failed, writes the new one and restarts", async () => {
    const { m, places } = await enrolled();
    writeFileSync(
      places.unit,
      readFileSync(places.unit, "utf-8").replace("SuccessExitStatus=130\n", "")
    );
    m.calls.length = 0;

    const again = await devboxd(m, enrollArgs(places));

    expect(again.code).toBe(0);
    expect(readFileSync(places.unit, "utf-8")).toContain(
      "SuccessExitStatus=130\n"
    );
    expect(systemctlCalls(m)).toEqual([
      "daemon-reload",
      "is-enabled devboxd.service",
      "is-active devboxd.service",
      "restart devboxd.service",
    ]);
  });

  test("with a log directory it cannot keep, fails with daemon.json as it was, and once that is fixed, writes it and restarts", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const before = readFileSync(places.settings, "utf-8");
    const elsewhere = path.join(m.base, "elsewhere");
    mkdirSync(elsewhere);
    rmSync(places.log, { recursive: true });
    symlinkSync(elsewhere, places.log);
    m.calls.length = 0;

    const refused = await devboxd(m, enrollArgs(places, "--trust=none"));

    expect(refused.code).toBe(1);
    expect(refused.err).toContain("cannot keep devboxd's action log");
    expect(readFileSync(places.settings, "utf-8")).toBe(before);
    expect(systemctlCalls(m)).toEqual([]);

    unlinkSync(places.log);
    const again = await devboxd(m, enrollArgs(places, "--trust=none"));

    expect(again.code).toBe(0);
    expect(
      readJson(DaemonConfig, readFileSync(places.settings, "utf-8")).trust
    ).toEqual([]);
    expect(systemctlCalls(m)).toContain("restart devboxd.service");
  });

  test("while it waits for the hub, a leave changes nothing and says so, and both keys stay", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const { answer } = m;
    const left: Promise<Option.Option<readonly string[]>>[] = [];

    m.answer = (url, request) => {
      left.push(runWith(m, dropTrust(places, KEY)).then(({ value }) => value));

      return answer(url, request);
    };

    const again = await devboxd(
      m,
      enrollArgs(places, `--trust=${KEY}`, `--trust=${OTHER}`),
      { DEVBOX_JOIN: `${CODE}-2` }
    );

    expect(again.code).toBe(0);
    expect(await Promise.all(left)).toEqual([Option.none()]);
    expect(
      readJson(DaemonConfig, readFileSync(places.settings, "utf-8")).trust
    ).toEqual([KEY, OTHER]);
  });

  test("while a leave changes the settings, refuses, and spends no code", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const before = written(places);

    const { value } = await runWith(
      m,
      aloneWithSettings(
        Effect.promise(
          async () =>
            await devboxd(m, enrollArgs(places, `--trust=${OTHER}`), {
              DEVBOX_JOIN: `${CODE}-2`,
            })
        )
      )
    );

    expect(value.code).toBe(1);
    expect(value.err).toContain("run this again in a minute");
    expect(m.requests).toHaveLength(1);
    expect(written(places)).toEqual(before);
  });

  test("stopped once it joined another hub, keeps that hub's token through a leave of the last one, and ends when run again", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const token = "made-up-join-token-of-another-hub";
    const codes = [`${CODE}-2`];

    m.answer = (url) =>
      url.startsWith(OTHER_HUB) && codes.pop() !== undefined
        ? { status: 200, body: JSON.stringify({ name: "edge-7", token }) }
        : { status: 403, body: "" };

    const join = async () =>
      await devboxd(
        m,
        [...enrollArgs(places, `--trust=${KEY}`), "--hub", OTHER_HUB].toSpliced(
          1,
          2
        ),
        { DEVBOX_JOIN: `${CODE}-2` }
      );

    chmodSync(places.etc, 0o555);
    const stopped = await join();
    chmodSync(places.etc, 0o755);
    expect(stopped.code).toBe(1);
    expect(readFileSync(places.token, "utf-8")).toBe(token);

    const { value } = await runWith(m, dropTrust(places, KEY));
    expect(value).toEqual(Option.some([]));
    expect(readFileSync(places.token, "utf-8")).toBe(token);

    const again = await join();
    expect(again.code).toBe(0);
    expect(
      readJson(DaemonConfig, readFileSync(places.settings, "utf-8"))
    ).toMatchObject({ hubUrl: OTHER_HUB, trust: [KEY] });
  });

  test("with no token saved and no code, refuses in one line, and writes and starts nothing", async () => {
    const { m, places } = rootMachine();

    const { code, out, err } = await devboxd(m, enrollArgs(places));

    expect(code).toBe(1);
    expect(out).toBe("");
    expect(err).toBe(
      [
        `Error: there is no join token in ${places.token}, and no code to trade for one`,
        `> make a code on the hub's page, and give it in DEVBOX_JOIN: DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN devboxd enroll --hub ${HUB}`,
        "",
      ].join("\n")
    );
    expect(existsSync(places.settings)).toBe(false);
    expect(existsSync(places.unit)).toBe(false);
    expect(systemctlCalls(m)).toEqual([]);
  });

  test("with --state at a directory already there, keeps that directory's mode", async () => {
    const { m, places } = rootMachine();
    mkdirSync(places.state, { recursive: true });
    chmodSync(places.state, 0o1777);

    const { code } = await devboxd(m, enrollArgs(places), {
      DEVBOX_JOIN: CODE,
    });

    expect(code).toBe(0);
    expect(statSync(places.state).mode & 0o7777).toBe(0o1777);
    expect(modeOf(places.token)).toBe(0o600);
  });

  const refusals = [
    {
      name: "not root",
      overrides: { uid: 1000 },
      says: "Error: devboxd enroll must run as root, since devboxd is a system service\n> run it with sudo: sudo devboxd enroll\n",
    },
    {
      name: "on a machine with no systemd",
      overrides: { systemd: false },
      says: "Error: devboxd enroll needs systemd, and it does not run on this machine\n",
    },
  ] as const;

  for (const r of refusals) {
    test(`${r.name}, refuses in one line, spends no code, and writes nothing`, async () => {
      const { m, places } = rootMachine(r.overrides);

      const { code, err } = await devboxd(m, enrollArgs(places), {
        DEVBOX_JOIN: CODE,
      });

      expect(code).toBe(1);
      expect(err).toBe(r.says);
      expect(m.requests).toEqual([]);
      expect(existsSync(places.state)).toBe(false);
      expect(existsSync(places.etc)).toBe(false);
      expect(existsSync(places.unit)).toBe(false);
      expect(systemctlCalls(m)).toEqual([]);
    });
  }
});

describe("devboxd disconnect", () => {
  test("stops and disables the unit, keeps every file, and can run twice", async () => {
    const { m, places } = await enrolled();
    const before = written(places);

    const first = await devboxd(m, ["disconnect"]);
    const second = await devboxd(m, ["disconnect"]);

    expect([first.code, second.code]).toEqual([0, 0]);
    expect(m.units.get(UNIT)).toEqual({ active: false, enabled: false });
    expect(written(places)).toEqual(before);
    expect(existsSync(places.binary)).toBe(true);
    expect(first.err).toContain(
      "stopped and disabled devboxd.service, and kept its files"
    );
  });

  test("and enroll after it, starts the unit again with the token it kept", async () => {
    const { m, places } = await enrolled();
    await devboxd(m, ["disconnect"]);

    const again = await devboxd(m, enrollArgs(places));

    expect(again.code).toBe(0);
    expect(m.units.get(UNIT)).toEqual({ active: true, enabled: true });
    expect(m.requests).toHaveLength(1);
  });
});

const leftOf = (places: Places) =>
  [places.unit, places.etc, places.state, places.log, places.binary].filter(
    (file) => existsSync(file)
  );

describe("devboxd uninstall", () => {
  test("after an enroll, stops the unit and leaves none of its paths, and can run twice", async () => {
    const { m, places } = await enrolled();
    writeRoot(m, "var/log/devbox/actions.log", "a made-up action\n");
    m.calls.length = 0;

    const first = await devboxd(m, uninstallArgs(places));

    expect(first.code).toBe(0);
    expect(leftOf(places)).toEqual([]);
    expect(m.units.get(UNIT)).toEqual({ active: false, enabled: false });
    expect(systemctlCalls(m)).toEqual([
      "disable --now devboxd.service",
      "daemon-reload",
    ]);

    const second = await devboxd(m, uninstallArgs(places));

    expect(second.code).toBe(0);
    expect(second.err).toContain("devboxd is uninstalled from this machine");
  });

  test("killed at any step, leaves the binary that finishes it, and never a token once that is gone", async () => {
    const steps = Array.from({ length: 12 }, (_, i) => i + 1);

    const runs = await Promise.all(
      steps.map(async (at) => {
        const { m, places } = await enrolled([`--trust=${KEY}`]);
        const killed = await devboxdKilledAt(m, uninstallArgs(places), {}, at);
        const left = leftOf(places);

        if (existsSync(places.binary)) {
          await devboxd(m, uninstallArgs(places));
        }

        return { at, left, killed: killed.code, after: leftOf(places) };
      })
    );

    expect(runs.filter(({ killed }) => killed === null).length).toBeGreaterThan(
      7
    );
    expect(runs.filter(({ after }) => after.length > 0)).toEqual([]);
  });

  test("while an enroll waits for its hub, refuses and removes nothing", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const { answer } = m;
    const tried: ReturnType<typeof devboxd>[] = [];

    m.answer = (url, request) => {
      tried.push(devboxd(m, uninstallArgs(places)));

      return answer(url, request);
    };

    const again = await devboxd(m, enrollArgs(places), {
      DEVBOX_JOIN: `${CODE}-2`,
    });

    expect(again.code).toBe(0);
    const refused = await Promise.all(tried);
    expect(refused.map(({ code }) => code)).toEqual([1]);
    expect(m.units.get(UNIT)).toEqual({ active: true, enabled: true });
    expect(existsSync(places.token)).toBe(true);
  });

  test("after an enroll whose unit did not start, leaves none of its paths", async () => {
    const { m, places } = rootMachine();
    m.respond = (argv) =>
      argv[0] === "systemctl" && argv[1] === "start"
        ? {
            code: 1,
            stdout: "",
            stderr: "Job for devboxd.service failed.\n",
          }
        : undefined;

    const half = await devboxd(m, enrollArgs(places), { DEVBOX_JOIN: CODE });

    expect(half.code).toBe(1);
    expect(half.err).toEndWith(
      "Error: systemctl start devboxd.service failed: Job for devboxd.service failed.\n> see why with: journalctl -u devboxd.service\n"
    );

    const { code } = await devboxd(m, uninstallArgs(places));

    expect(code).toBe(0);
    expect(leftOf(places)).toEqual([]);
    expect(m.units.get(UNIT)).toEqual({ active: false, enabled: false });
  });

  test("after an enroll that saved only its token, removes it, and asks systemd nothing", async () => {
    const { m, places } = rootMachine();
    writeRoot(m, "var/lib/devbox/hub-join", TOKEN);

    const { code } = await devboxd(m, uninstallArgs(places));

    expect(code).toBe(0);
    expect(leftOf(places)).toEqual([]);
    expect(systemctlCalls(m)).toEqual([]);
  });

  test("with --etc at a directory that holds other files, removes only what devboxd wrote, and keeps the directory", async () => {
    const { m, places } = await enrolled();
    const other = path.join(places.etc, "other.conf");
    const leftover = `${places.settings}.made-up-nonce-0123456789`;
    writeFileSync(other, "a made-up setting of another program\n");
    writeFileSync(leftover, "{}\n");

    const { code, err } = await devboxd(m, uninstallArgs(places));

    expect(code).toBe(0);
    expect(readFileSync(other, "utf-8")).toBe(
      "a made-up setting of another program\n"
    );
    expect(readdirSync(places.etc)).toEqual(["other.conf"]);
    expect(leftOf(places)).toEqual([places.etc]);
    expect(err).toContain(
      `kept ${places.etc}, since it holds files devboxd did not write`
    );
  });

  test("from a checkout, keeps the checkout and the runtime it runs on", async () => {
    const { m, places } = await enrolled();
    m.self = ["/opt/bun", "/opt/devbox/packages/daemon/src/main.ts"];

    const { code, err } = await devboxd(m, uninstallArgs(places));

    expect(code).toBe(0);
    expect(err).not.toContain("/opt/bun");
    expect(err).not.toContain("/opt/devbox");
  });

  test("and enroll refuse --etc and --state at a path with .., or a relative one, and touch nothing", async () => {
    const { m, places } = await enrolled();
    const before = written(places);
    m.calls.length = 0;
    m.requests.length = 0;

    const refused = ["--etc", "--state"].flatMap((flag) =>
      [`${places.etc}/..`, "etc/devbox"].flatMap((dir) => [
        ["enroll", "--hub", HUB, flag, dir],
        ["uninstall", flag, dir],
      ])
    );

    const ran = await Promise.all(
      refused.map(async (args) => await devboxd(m, args, { DEVBOX_JOIN: CODE }))
    );

    expect(ran.map(({ code }) => code)).toEqual(refused.map(() => 2));
    expect(written(places)).toEqual(before);
    expect(leftOf(places)).toHaveLength(5);
    expect(m.calls).toEqual([]);
    expect(m.requests).toEqual([]);
  });

  test("not as root, refuses in one line, and removes nothing", async () => {
    const { m, places } = await enrolled();
    writeRoot(m, "var/log/devbox/actions.log", "a made-up action\n");
    m.uid = 1000;

    const { code, err } = await devboxd(m, uninstallArgs(places));

    expect(code).toBe(1);
    expect(err).toBe(
      "Error: devboxd uninstall must run as root, since devboxd is a system service\n> run it with sudo: sudo devboxd uninstall\n"
    );
    expect(leftOf(places)).toHaveLength(5);
  });
});

const USER = "edge";

const checkLine = (fields: { readonly [key: string]: Json } = {}) =>
  `${JSON.stringify({
    protocol: AGENT_PROTOCOL,
    spokeTookHub: false,
    spoke: false,
    recorded: true,
    ...fields,
  })}\n`;

const isUserSide = (argv: readonly string[]) => argv[0] === "systemd-run";

const isCheck = (argv: readonly string[]) =>
  isUserSide(argv) && argv.includes("--check");

const agentIs = (m: FakeMachine, missing: string | null, user = USER) => {
  writeRoot(
    m,
    "run/devboxd/workspace.state",
    `${JSON.stringify({ heardAt: null, user, missing })}\n`
  );
};

const workspaceMachine = (
  check: Ran = ranOk(checkLine()),
  adopt: Ran = ranOk("")
) => {
  const machine = rootMachine();
  writeRoot(machine.m, "etc/passwd", PASSWD);
  agentIs(machine.m, null);
  writeRoot(machine.m, "run/devboxd/hub-connected", "");
  machine.m.respond = (argv) => {
    if (isUserSide(argv)) {
      return isCheck(argv) ? check : adopt;
    }
  };

  return machine;
};

const ranOk = (stdout: string) => ({ stdout, code: 0, stderr: "" });

const workspaceFileOf = (places: Places) => path.join(places.etc, "workspace");

const allWritten = (places: Places) => [
  ...written(places),
  readFileSync(workspaceFileOf(places), "utf-8"),
];

const enrollAs = async (
  { m, places }: { readonly m: FakeMachine; readonly places: Places },
  ...more: readonly string[]
) =>
  await devboxd(m, enrollArgs(places, `--trust=${KEY}`, ...more), {
    DEVBOX_JOIN: CODE,
  });

describe("devboxd enroll --workspace", () => {
  test("looks the user up, checks their devbox as them, and writes the user for devbox up beside settings only root reads", async () => {
    const machine = workspaceMachine();
    const { places } = machine;
    const ran = await enrollAs(machine, "--workspace", USER);

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(
      readJson(DaemonConfig, readFileSync(places.settings, "utf-8"))
    ).toEqual({
      hubUrl: HUB,
      trust: [KEY],
      workspace: { user: USER },
      ops: [],
    });
    expect(modeOf(places.settings)).toBe(0o600);
    expect(readFileSync(workspaceFileOf(places), "utf-8")).toBe(`${USER}\n`);
    expect(modeOf(workspaceFileOf(places))).toBe(0o644);
    expect(readFileSync(places.unit, "utf-8")).toContain(
      "RestartSec=5\nRuntimeDirectory=devboxd\nRuntimeDirectoryMode=0755\n"
    );
    expect(ran.err).toContain(
      `reporting this machine to ${HUB} as root, and carrying the workspace of ${USER}`
    );
  });

  test("runs the check as the user's uid in a unit of its own, with no ${ in any word, a pipe for stdin, and no join code anywhere", async () => {
    const machine = workspaceMachine();
    const { m } = machine;
    await enrollAs(machine, "--workspace", USER);

    const checks = m.runs.filter(({ argv }) => isCheck(argv));

    expect(checks.map(({ argv }) => argv)).toEqual([
      [
        "systemd-run",
        "--uid=1000",
        "--wait",
        "--pipe",
        "--quiet",
        "--collect",
        "-p",
        "RuntimeMaxSec=120",
        "--setenv=XDG_RUNTIME_DIR=/run/user/1000",
        "--",
        "/bin/sh",
        "-c",
        'exec "$HOME/.local/bin/devbox" workspace adopt "$@"',
        "devbox",
        "--check",
        "--hub",
        HUB,
        `--trust=${KEY}`,
      ],
    ]);
    expect(
      checks.flatMap(({ argv }) => argv).filter((word) => word.includes("${"))
    ).toEqual([]);
    expect(checks.map(({ env }) => env)).toEqual([undefined]);
    expect(m.stdin.get(checks[0]?.argv.join(" ") ?? "")).toBe("");
    expect(m.calls.flat().filter((word) => word.includes(CODE))).toEqual([]);
  });

  test("writes workspace into ops only when --ops names it", async () => {
    const without = workspaceMachine();
    await enrollAs(without, "--workspace", USER, "--ops", "journal");
    const named = workspaceMachine();
    await enrollAs(named, "--workspace", USER, "--ops", "workspace,journal");

    expect(
      [without, named].map(
        ({ places }) =>
          readJson(DaemonConfig, readFileSync(places.settings, "utf-8")).ops
      )
    ).toEqual([["journal"], ["workspace", "journal"]]);
  });

  test("given up and then named for another user, gives that user's workspace to no hub until --ops names it", async () => {
    const machine = workspaceMachine();
    await enrollAs(machine, "--workspace", USER, "--ops", "workspace,journal");
    const same = await enrollAs(machine, "--workspace", USER);
    const kept = settingsOf(machine.places).ops;
    const none = await enrollAs(machine, "--workspace", "none");

    expect([same.code, none.code]).toEqual([0, 0]);
    expect(kept).toEqual(["workspace", "journal"]);
    expect(settingsOf(machine.places)).toMatchObject({
      workspace: null,
      ops: ["journal"],
    });
    expect(none.err).toContain("allowed workspace, and no longer does");
  });

  test("run again with the same workspace, changes and restarts nothing", async () => {
    const machine = workspaceMachine();
    await enrollAs(machine, "--workspace", USER);
    const before = allWritten(machine.places);

    machine.m.calls.length = 0;

    const again = await enrollAs(machine, "--workspace", USER);

    expect(again.code).toBe(0);
    expect(allWritten(machine.places)).toEqual(before);
    expect(systemctlCalls(machine.m)).toEqual([
      "is-enabled devboxd.service",
      "is-active devboxd.service",
    ]);
    expect(again.err).toContain(
      "devboxd.service already runs with these settings"
    );
  });

  test("a run without --workspace, when daemon.json names one, refuses saying how to keep or give it up, and changes nothing", async () => {
    const machine = workspaceMachine();
    await enrollAs(machine, "--workspace", USER);
    const before = allWritten(machine.places);

    machine.m.requests.length = 0;

    const again = await enrollAs(machine, "--ops", "journal");

    expect(again.code).toBe(1);
    expect(again.err).toBe(
      [
        `Error: ${machine.places.settings} names the workspace of ${USER}, and this run names none`,
        `> run this again with --workspace ${USER} to keep it, or --workspace none to give it up`,
        "",
      ].join("\n")
    );
    expect(allWritten(machine.places)).toEqual(before);
    expect(machine.m.requests).toEqual([]);
  });

  test("--workspace none gives it up: daemon.json names none, the file is gone, and the unit makes no /run/devboxd", async () => {
    const machine = workspaceMachine();
    await enrollAs(machine, "--workspace", USER);
    const again = await enrollAs(machine, "--workspace", "none");

    expect(again.code).toBe(0);
    expect(
      readJson(DaemonConfig, readFileSync(machine.places.settings, "utf-8"))
        .workspace
    ).toBeNull();
    expect(existsSync(workspaceFileOf(machine.places))).toBe(false);
    expect(readFileSync(machine.places.unit, "utf-8")).not.toContain(
      "RuntimeDirectory"
    );
    expect(again.err).toContain(`removed ${workspaceFileOf(machine.places)}`);
  });

  test("with another --etc, says devbox up will not see the workspace", async () => {
    const machine = workspaceMachine();
    const etc = path.join(machine.m.base, "opt", "devbox");

    const places = {
      ...machine.places,
      etc,
      settings: path.join(etc, "daemon.json"),
    };

    const ran = await enrollAs({ m: machine.m, places }, "--workspace", USER);

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(
      `devbox up reads ${path.join(machine.m.etc, "devbox", "workspace")} alone, so as ${USER} it will not see that devboxd carries that user: --etc names ${etc}`
    );
  });

  test("uninstall after it removes the workspace file with devboxd's other files", async () => {
    const machine = workspaceMachine();
    await enrollAs(machine, "--workspace", USER);
    const ran = await devboxd(machine.m, uninstallArgs(machine.places));

    expect(ran.code).toBe(0);
    expect(existsSync(workspaceFileOf(machine.places))).toBe(false);
    expect(leftOf(machine.places)).toEqual([]);
  });

  const refusals: readonly {
    readonly name: string;
    readonly args: readonly string[];
    readonly check?: Ran;
    readonly says: string;
  }[] = [
    {
      name: "root",
      args: ["--workspace", "root"],
      says: "Error: root is uid 0, and devboxd carries no workspace as root\n> name the local user T3 Code and the agents run as\n",
    },
    {
      name: "a user passwd does not list",
      args: ["--workspace", "ghost"],
      says: "Error: there is no user ghost here\n> name the local user T3 Code and the agents run as\n",
    },
    {
      name: "a user who has no devbox",
      args: ["--workspace", USER],
      check: {
        code: 127,
        stdout: "",
        stderr: "/bin/sh: 1: exec: /home/edge/.local/bin/devbox: not found\n",
      },
      says: `Error: ${USER} has no devbox at ~/.local/bin/devbox\n> install devbox as ${USER}, then run this again\n`,
    },
    {
      name: "a user whose devbox knows no workspace command",
      args: ["--workspace", USER],
      check: {
        code: 2,
        stdout: "DESCRIPTION\n  made-up help\n",
        stderr: 'Unknown subcommand "workspace"\n',
      },
      says: `Error: ${USER}'s devbox does not know devbox workspace adopt --check as devboxd asks it\n> update devbox as ${USER}, then run this again\n`,
    },
    {
      name: "a user whose devbox speaks an older protocol",
      args: ["--workspace", USER],
      check: ranOk(checkLine({ protocol: AGENT_PROTOCOL - 1 })),
      says: `Error: ${USER}'s devbox speaks protocol ${AGENT_PROTOCOL - 1}, and devboxd speaks ${AGENT_PROTOCOL}\n> update devbox as ${USER}, then run this again\n`,
    },
    {
      name: "a user whose devbox speaks a newer protocol",
      args: ["--workspace", USER],
      check: ranOk(checkLine({ protocol: AGENT_PROTOCOL + 1 })),
      says: `Error: ${USER}'s devbox speaks protocol ${AGENT_PROTOCOL + 1}, and devboxd speaks ${AGENT_PROTOCOL}\n> update devboxd with daemon.sh, then run this again\n`,
    },
    {
      name: "a user whose devbox does not say whether it runs a spoke",
      args: ["--workspace", USER],
      check: ranOk(
        `${JSON.stringify({ protocol: AGENT_PROTOCOL, spokeTookHub: false })}\n`
      ),
      says: `Error: ${USER}'s devbox did not say whether it runs a spoke\n> update devbox as ${USER}, then run this again\n`,
    },
    {
      name: "a user whose devbox does not say whether devbox up has run",
      args: ["--workspace", USER],
      check: ranOk(
        `${JSON.stringify({ protocol: AGENT_PROTOCOL, spokeTookHub: false, spoke: false })}\n`
      ),
      says: `Error: ${USER}'s devbox does not say whether devbox up has run, which devboxd asks before it takes over\n> update devbox as ${USER}, then run this again\n`,
    },
    {
      name: "a user whose devbox refuses, with control characters in what it says",
      args: ["--workspace", USER],
      check: {
        code: 1,
        stdout: "",
        stderr:
          "\u001B]0;made-up title\u0007Error: a run the spoke started is still going\r\n> run this again when it ends\n",
      },
      says: `Error: ${USER}'s devbox refused to hand this machine to devboxd: ]0;made-up titleError: a run the spoke started is still going > run this again when it ends\n> nothing has changed; fix what it names, then run this again\n`,
    },
    {
      name: "a run with no --trust",
      args: ["--workspace", USER, "--trust-none"],
      says: "Error: --workspace needs a --trust, the key of the hub that may ask for the workspace\n> give the key devbox hub key prints as --trust=<key>\n",
    },
  ];

  for (const r of refusals) {
    test(`for ${r.name}, refuses, spends no code, and writes nothing`, async () => {
      const machine = workspaceMachine(r.check);
      const { m, places } = machine;
      const noTrust = r.args.includes("--trust-none");

      const ran = await devboxd(
        m,
        enrollArgs(
          places,
          ...(noTrust ? [] : [`--trust=${KEY}`]),
          ...r.args.filter((arg) => arg !== "--trust-none")
        ),
        { DEVBOX_JOIN: CODE }
      );

      expect(ran.code).toBe(1);
      expect(ran.err).toBe(r.says);
      expect(m.requests).toEqual([]);
      expect(existsSync(places.etc)).toBe(false);
      expect(existsSync(places.state)).toBe(false);
      expect(existsSync(places.unit)).toBe(false);
      expect(systemctlCalls(m)).toEqual([]);
    });
  }

  test("reads no more than 16 KB of what the check says", async () => {
    const machine = workspaceMachine({
      code: 1,
      stdout: "",
      stderr: `${"a".repeat(20_000)}made-up tail`,
    });

    const ran = await enrollAs(machine, "--workspace", USER);

    expect(ran.code).toBe(1);
    expect(ran.err).not.toContain("made-up tail");
    expect(ran.err).toContain("a".repeat(16 * 1024));
    expect(ran.err).not.toContain("a".repeat(16 * 1024 + 1));
  });
});

const userSides = (m: FakeMachine) =>
  m.runs.filter(({ argv }) => isUserSide(argv)).map(({ argv }) => argv);

const SPOKE = ranOk(
  checkLine({ spoke: true, spokeTookHub: true, recorded: true })
);

const tradesOf = (m: FakeMachine) =>
  m.requests.map(({ body }) =>
    readJson(Schema.Record(Schema.String, Schema.String), String(body))
  );

const LOSES =
  "the page loses Apply, Update and the rest of edge's workspace, which the spoke took from this hub, until --ops names workspace";

describe("devboxd enroll --workspace, over a user's spoke", () => {
  test("checks, trades the code, starts devboxd, then hands the user's side over as the user, the way it ran the check", async () => {
    const machine = workspaceMachine(SPOKE);
    const { m } = machine;
    const order: string[] = [];
    const { answer, respond } = m;
    m.answer = (url, request) => {
      order.push("trade");

      return answer(url, request);
    };

    m.respond = (argv) => {
      if (isUserSide(argv)) {
        order.push(isCheck(argv) ? "check" : "adopt");
      } else if (argv.includes("start")) {
        order.push("start");
      }

      return respond(argv);
    };

    const ran = await enrollAs(
      machine,
      "--workspace",
      USER,
      "--ops",
      "workspace"
    );

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
    expect(order).toEqual(["check", "trade", "start", "adopt"]);

    const [check = [], adopt = []] = userSides(m);
    expect(adopt).toEqual(check.filter((word) => word !== "--check"));
    expect(adopt.filter((word) => word.includes("${"))).toEqual([]);
    expect(m.stdin.get(adopt.join(" "))).toBe("");
    expect(m.calls.flat().filter((word) => word.includes(CODE))).toEqual([]);
    expect(ran.err).toContain(`the workspace agent of ${USER} is connected`);
    expect(ran.err).not.toContain("the page loses");
  });

  test("without workspace in --ops, says the page loses what the spoke took", async () => {
    const took = workspaceMachine(SPOKE);
    const ran = await enrollAs(took, "--workspace", USER, "--ops", "journal");
    expect(ran.code).toBe(0);
    expect(ran.err).toContain(LOSES);

    const readOnly = workspaceMachine(
      ranOk(checkLine({ spoke: true, recorded: true }))
    );

    const quiet = await enrollAs(readOnly, "--workspace", USER);
    expect(quiet.code).toBe(0);
    expect(quiet.err).not.toContain("the page loses");
  });

  for (const [why, etc, env, says] of [
    [
      "with no code",
      null,
      {},
      "without a code devboxd cannot tell that its join token is for that spoke's name",
    ],
    [
      "with another --etc, which the user's devbox never reads",
      "/opt/made-up",
      { DEVBOX_JOIN: CODE },
      "it can hand over only to a devboxd whose settings are in /etc/devbox",
    ],
  ] as const) {
    test(`${why}, refuses, though it holds a token, and changes nothing`, async () => {
      const machine = workspaceMachine(SPOKE);
      const { m, places } = machine;
      writeRoot(m, "var/lib/devbox/hub-join", TOKEN);

      const ran = await devboxd(
        m,
        enrollArgs(
          { ...places, etc: etc ?? places.etc },
          `--trust=${KEY}`,
          "--workspace",
          USER
        ),
        env
      );

      expect(ran.code).toBe(1);
      expect(ran.err).toContain(says);
      expect(m.requests).toEqual([]);
      expect(readdirSync(places.state)).toEqual(["hub-join"]);
      expect(existsSync(places.etc)).toBe(false);
      expect(existsSync(places.unit)).toBe(false);
      expect(existsSync(places.log)).toBe(false);
      expect(systemctlCalls(m)).toEqual([]);
      expect(userSides(m)).toHaveLength(1);
    });
  }

  test("a code the hub refuses writes no setting and starts nothing, and says in one line to make a new one", async () => {
    const machine = workspaceMachine(SPOKE);
    const { m, places } = machine;
    m.answer = () => ({ status: 403, body: "{}" });

    const ran = await enrollAs(machine, "--workspace", USER);

    expect(ran.code).toBe(1);
    expect(ran.err).toEndWith(
      `Error: the hub at ${HUB} refused the code: it is spent, expired or unknown\n> make a new code for this machine on the hub's page, then run this again with it\n`
    );
    expect(existsSync(places.etc)).toBe(false);
    expect(existsSync(places.state)).toBe(false);
    expect(systemctlCalls(m)).toEqual([]);
    expect(userSides(m)).toHaveLength(1);
  });

  test("a hand-over that fails after the trade exits 1 with the command that finishes it, which spends no code and restarts nothing", async () => {
    const machine = workspaceMachine(SPOKE, {
      code: 1,
      stdout: "",
      stderr: `\u001B[31mError: a run the spoke started is still going\r\n> run this again when the run ends\n${"a".repeat(20_000)}made-up tail`,
    });

    const { m } = machine;
    const flags = ["--workspace", USER, "--ops", "workspace"];
    const failed = await enrollAs(machine, ...flags);

    expect(failed.code).toBe(1);
    expect(failed.err).toContain(
      "[31mError: a run the spoke started is still going > run this again when the run ends"
    );
    expect(failed.err).not.toContain("\u001B");
    expect(failed.err).not.toContain("made-up tail");
    expect(failed.err).toContain(
      `finish with the same command: DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN devboxd enroll --hub ${HUB} --trust=${KEY} --workspace ${USER} --ops workspace`
    );
    expect(failed.err).not.toContain(CODE);
    expect(failed.err).not.toContain(TOKEN);

    m.respond = (argv) => {
      if (isUserSide(argv)) {
        return isCheck(argv) ? SPOKE : ranOk("");
      }
    };

    m.calls.length = 0;
    const again = await enrollAs(machine, ...flags);

    expect({ code: again.code, err: again.err }).toMatchObject({ code: 0 });
    expect(m.requests).toHaveLength(1);
    expect(systemctlCalls(m)).toEqual([
      "is-enabled devboxd.service",
      "is-active devboxd.service",
    ]);
  });

  test("for a user who never ran devbox up, starts devboxd and says what starts the agent, and asks for no hand-over", async () => {
    const machine = workspaceMachine(ranOk(checkLine({ recorded: false })));
    agentIs(machine.m, "the workspace agent has not connected");
    const ran = await enrollAs(machine, "--workspace", USER);

    expect(ran.code).toBe(0);
    expect(ran.err).toContain(
      `Run it as ${USER}, and it starts the workspace agent`
    );
    expect(userSides(machine.m)).toHaveLength(1);
  });

  for (const [why, user, missing, says] of [
    [
      "an agent that never connects",
      USER,
      "the workspace agent has not connected since devboxd started",
      "after 60 s the workspace agent has not connected since devboxd started",
    ],
    [
      "a state that is another user's",
      "someone-else",
      null,
      "after 60 s devboxd has not said how the workspace is",
    ],
  ] as const) {
    test(`with ${why}, waits a minute, then exits 1 saying why and how to finish`, async () => {
      const machine = workspaceMachine(SPOKE);
      agentIs(machine.m, missing, user);

      const ran = await devboxdOnTestClock(
        machine.m,
        enrollArgs(machine.places, `--trust=${KEY}`, "--workspace", USER),
        { DEVBOX_JOIN: CODE }
      );

      expect(ran.code).toBe(1);
      expect(ran.err).toContain(says);
      expect(ran.err).toContain("Finish with the same command: ");
      expect(ran.waitedMs).toBeGreaterThanOrEqual(60_000);
    });
  }

  test("with a hub that takes no connection from devboxd, waits a minute, then exits 1 with the user's side as it was", async () => {
    const machine = workspaceMachine(SPOKE);
    unlinkSync(path.join(machine.m.base, "run/devboxd/hub-connected"));

    const ran = await devboxdOnTestClock(
      machine.m,
      enrollArgs(machine.places, `--trust=${KEY}`, "--workspace", USER),
      { DEVBOX_JOIN: CODE }
    );

    expect(ran.code).toBe(1);
    expect(ran.err).toContain(
      `after 60 s devboxd has no connection to the hub at ${HUB}`
    );
    expect(ran.waitedMs).toBeGreaterThanOrEqual(60_000);
    expect(userSides(machine.m).every(isCheck)).toBe(true);
  });

  test("with no spoke to retire, waits for no hub", async () => {
    const machine = workspaceMachine();
    unlinkSync(path.join(machine.m.base, "run/devboxd/hub-connected"));
    const ran = await enrollAs(machine, "--workspace", USER);

    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });
  });
});

describe("the token devboxd holds, when it trades a code", () => {
  const second = "made-up-second-code-77";

  const joinAgain = async (
    { m, places }: { readonly m: FakeMachine; readonly places: Places },
    hub = HUB
  ) => {
    m.answer = () => ({
      status: 200,
      body: JSON.stringify({ name: "edge-7", token: "made-up-new-token" }),
    });

    return await devboxd(
      m,
      enrollArgs(places).map((arg) => (arg === HUB ? hub : arg)),
      { DEVBOX_JOIN: second }
    );
  };

  test("is named as the one to replace to the hub that gave it, and is said nowhere", async () => {
    const machine = await enrolled();
    const ran = await joinAgain(machine);

    expect(ran.code).toBe(0);
    expect(tradesOf(machine.m)).toEqual([
      { code: CODE },
      { code: second, replaces: TOKEN },
    ]);
    expect(readFileSync(machine.places.token, "utf-8")).toBe(
      "made-up-new-token"
    );
    expect(systemctlCalls(machine.m)).toContain("restart devboxd.service");
    expect(ran.err).not.toContain(TOKEN);
    expect(ran.err).not.toContain("made-up-new-token");
  });

  test("from before enroll kept a record, is named to the hub daemon.json names", async () => {
    const machine = await enrolled();
    unlinkSync(path.join(machine.places.state, "hub-join-traded"));
    await joinAgain(machine);

    expect(tradesOf(machine.m).at(-1)).toEqual({
      code: second,
      replaces: TOKEN,
    });
  });

  test("is named to its hub when the URL only spells out the default port", async () => {
    const machine = await enrolled();
    await joinAgain(machine, `${HUB}:443`);

    expect(tradesOf(machine.m).at(-1)).toEqual({
      code: second,
      replaces: TOKEN,
    });
  });

  test("is not given to a hub nothing says it came from", async () => {
    const { m, places } = await enrolled();
    unlinkSync(path.join(places.state, "hub-join-traded"));
    const etc = path.join(m.base, "opt", "made-up");
    const ran = await devboxd(m, enrollArgs({ ...places, etc }));

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("is not known to be for this hub");
    expect(existsSync(etc)).toBe(false);
  });

  test("is not kept for another hub when no code comes with it", async () => {
    const { m, places } = await enrolled();
    const before = readFileSync(places.settings, "utf-8");

    const ran = await devboxd(
      m,
      enrollArgs(places).map((arg) =>
        arg === HUB ? "https://other.example.com" : arg
      )
    );

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("is not known to be for this hub");
    expect(readFileSync(places.settings, "utf-8")).toBe(before);
  });

  test("is never sent to another hub", async () => {
    const machine = await enrolled();
    const ran = await joinAgain(machine, "https://other.example.com");

    expect(ran.code).toBe(0);
    expect(tradesOf(machine.m).at(-1)).toEqual({ code: second });
  });

  test("keeps the hashes of the code and the token beside it, readable by root alone, and never either one", async () => {
    const { places } = await enrolled();
    const file = path.join(places.state, "hub-join-traded");
    const text = readFileSync(file, "utf-8");

    expect(modeOf(file)).toBe(0o600);
    expect(text).not.toContain(CODE);
    expect(text).not.toContain(TOKEN);
    expect(readdirSync(places.state).toSorted()).toEqual([
      "hub-join",
      "hub-join-traded",
    ]);
  });

  test("to a hub too old to take it, says to update the hub, and keeps that token", async () => {
    const machine = await enrolled();
    machine.m.answer = () => ({ status: 400, body: "{}" });

    const ran = await devboxd(machine.m, enrollArgs(machine.places), {
      DEVBOX_JOIN: second,
    });

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("update the hub, then run this again");
    expect(readFileSync(machine.places.token, "utf-8")).toBe(TOKEN);
  });
});

const argsIn = (command: string | null, { etc, state }: Places) => [
  ...(command ?? "").split(" ").slice(2),
  "--etc",
  etc,
  "--state",
  state,
];

describe("the devboxd enroll the hub's page gives", () => {
  const hub = { key: KEY, url: HUB };

  test("works on a machine with a workspace, where the same one without --workspace is refused", async () => {
    const machine = workspaceMachine();
    const { m, places } = machine;
    await enrollAs(machine, "--workspace", USER, "--ops", "workspace");

    const ops = ["journal", "workspace"];
    const without = enrollCommand(hub, { name: "edge-7" }, ops);
    const refused = await devboxd(m, argsIn(without, places));
    expect(refused.code).toBe(1);
    expect(refused.err).toContain(`names the workspace of ${USER}`);
    expect(settingsOf(places).ops).toEqual(["workspace"]);

    const given = enrollCommand(
      hub,
      { name: "edge-7", workspace: { user: USER } },
      ops
    );

    const ran = await devboxd(m, argsIn(given, places));
    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });

    expect(settingsOf(places)).toMatchObject({
      ops,
      trust: [KEY],
      workspace: { user: USER },
    });
  });

  test("makes a machine trust a hub whose key is new, and keeps what it allowed", async () => {
    const machine = workspaceMachine();
    const { m, places } = machine;

    await devboxd(
      m,
      enrollArgs(
        places,
        `--trust=${OTHER}`,
        "--workspace",
        USER,
        "--ops",
        "journal"
      ),
      { DEVBOX_JOIN: CODE }
    );

    expect(settingsOf(places).trust).toEqual([OTHER]);

    const command = enrollToTrust(
      hub,
      { name: "edge-7", workspace: { user: USER } },
      settingsOf(places).ops
    );

    const ran = await devboxd(m, argsIn(command, places));
    expect({ code: ran.code, err: ran.err }).toMatchObject({ code: 0 });

    expect(settingsOf(places)).toMatchObject({
      ops: ["journal", "workspace"],
      trust: [KEY],
      workspace: { user: USER },
    });
  });
});
