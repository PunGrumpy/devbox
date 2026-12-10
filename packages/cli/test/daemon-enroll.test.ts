import { describe, expect, test } from "bun:test";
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

import { DaemonConfig } from "@devbox/machine/daemon-config.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { writeRoot } from "./support/proc.ts";
import { devboxd } from "./support/run.ts";

const HUB = "https://hub.example.com";
const CODE = "made-up-join-code-4f2a9c";
const TOKEN = "made-up-join-token-0123456789";
const KEY = publicKeyOf(dashedHubKey());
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
      'Error: --ops names "nonsense", which is not an op devboxd does\n> name any of restart-unit, reboot, updates, journal, with a comma between\n'
    );
    expect(m.requests).toEqual([]);
    expect(existsSync(places.state)).toBe(false);
    expect(existsSync(places.etc)).toBe(false);
    expect(existsSync(places.unit)).toBe(false);
  });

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

  test("with a log directory it cannot keep, fails with daemon.json as it was, and once that is fixed, writes it and restarts", async () => {
    const { m, places } = await enrolled([`--trust=${KEY}`]);
    const before = readFileSync(places.settings, "utf-8");
    const elsewhere = path.join(m.base, "elsewhere");
    mkdirSync(elsewhere);
    rmSync(places.log, { recursive: true });
    symlinkSync(elsewhere, places.log);
    m.calls.length = 0;

    const refused = await devboxd(m, enrollArgs(places));

    expect(refused.code).toBe(1);
    expect(refused.err).toContain("cannot keep devboxd's action log");
    expect(readFileSync(places.settings, "utf-8")).toBe(before);
    expect(systemctlCalls(m)).toEqual([]);

    unlinkSync(places.log);
    const again = await devboxd(m, enrollArgs(places));

    expect(again.code).toBe(0);
    expect(
      readJson(DaemonConfig, readFileSync(places.settings, "utf-8")).trust
    ).toEqual([]);
    expect(systemctlCalls(m)).toContain("restart devboxd.service");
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
