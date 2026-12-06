import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { fleetSnapshot, Report } from "@devbox/machine/fleet.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import type { AppStatus } from "@devbox/machine/vitals.ts";
import { DateTime, Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { poll, start } from "./support/run.ts";

const NOW = DateTime.makeUnsafe("2026-11-30T12:00:00.000Z");

const dataOf = (m: FakeMachine) => path.join(m.base, "data");

const setUp = () => {
  const m = makeMachine({ userBus: true });
  const record = path.join(m.home, ".config/devbox/machine.json");
  mkdirSync(path.dirname(record), { recursive: true });
  writeFileSync(
    record,
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: dataOf(m),
      baseDir: path.join(dataOf(m), ".t3"),
      t3: path.join(dataOf(m), ".local/bin/t3"),
      up: ["--data", dataOf(m)],
    })
  );

  return m;
};

const put = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "");
};

const appsOf = async (m: FakeMachine) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start({ HOME: m.home }, ["spoke", "--port", String(port)], {
    machine: m,
  });

  try {
    await poll(
      () => (spoke.err().includes("spoke:") ? true : undefined),
      100,
      20
    );
    const response = await fetch(`http://127.0.0.1:${port}/api/spoke`);

    return Schema.decodeUnknownSync(SpokeAnswer)(await response.text()).apps;
  } finally {
    await spoke.stop();
  }
};

describe("the apps a spoke reports", () => {
  test("lists each app installed here with its version and whether it runs, and nothing else", async () => {
    const m = setUp();
    put(path.join(m.home, ".local/bin/herdr"));
    put(path.join(dataOf(m), ".local/opt/orca-server/bin/orca-ide"));
    m.units.set("user:orca-serve.service", { active: true, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "herdr", version: "0.4.1", running: false },
      { id: "orca", version: null, running: true },
    ]);
  });

  test("Rex installed and not answering, and Orca's unit stopped, are reported as not running", async () => {
    const m = setUp();
    m.binaries.add("rex");
    put(path.join(dataOf(m), ".local/opt/orca-server/bin/orca-ide"));

    expect(await appsOf(m)).toEqual([
      { id: "rex", version: null, running: false },
      { id: "orca", version: null, running: false },
    ]);
  });

  test("a spoke a system unit runs, without XDG_RUNTIME_DIR, reaches the user's manager in /run/user/<uid> and judges Orca and Rex", async () => {
    const m = setUp();
    m.env = {};
    m.binaries.add("rex");
    put(path.join(dataOf(m), ".local/opt/orca-server/bin/orca-ide"));
    m.units.set("user:orca-serve.service", { active: true, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "rex", version: null, running: false },
      { id: "orca", version: null, running: true },
    ]);
  });

  test("with no user manager this spoke can reach, Orca and a Rex that does not answer are not judged, rather than called stopped", async () => {
    const m = setUp();
    m.env = {};
    m.runUserDir = false;
    m.binaries.add("rex");
    put(path.join(dataOf(m), ".local/opt/orca-server/bin/orca-ide"));
    m.units.set("user:orca-serve.service", { active: true, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "rex", version: null, running: false, judged: false },
      { id: "orca", version: null, running: false, judged: false },
    ]);
  });

  test("agent-browser installed under <data> is reported with its version, and as not running, since it keeps no server", async () => {
    const m = setUp();
    put(path.join(dataOf(m), ".local/bin/agent-browser"));

    expect(await appsOf(m)).toEqual([
      { id: "agent-browser", version: "0.45.0", running: false },
    ]);
  });

  test("Board installed under <data> is reported with the version npm installed, running while its unit is active, and with no URL", async () => {
    const m = setUp();

    const pkg = path.join(
      dataOf(m),
      ".local/lib/node_modules/@vercel/board/package.json"
    );

    mkdirSync(path.dirname(pkg), { recursive: true });
    writeFileSync(
      pkg,
      JSON.stringify({ name: "@vercel/board", version: "0.57.0" })
    );
    m.units.set("user:devbox-board.service", { active: true, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "board", version: "0.57.0", running: true },
    ]);

    m.units.set("user:devbox-board.service", { active: false, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "board", version: "0.57.0", running: false },
    ]);
  });

  test("Board kept by a system unit is running while that unit is active, whatever the user manager says", async () => {
    const m = setUp();

    const pkg = path.join(
      dataOf(m),
      ".local/lib/node_modules/@vercel/board/package.json"
    );

    mkdirSync(path.dirname(pkg), { recursive: true });
    writeFileSync(
      pkg,
      JSON.stringify({ name: "@vercel/board", version: "0.57.0" })
    );
    put(path.join(m.etc, "systemd/system/devbox-board.service"));
    m.units.set("system:devbox-board.service", {
      active: true,
      enabled: true,
    });

    expect(await appsOf(m)).toEqual([
      { id: "board", version: "0.57.0", running: true },
    ]);

    m.units.set("system:devbox-board.service", {
      active: false,
      enabled: true,
    });
    m.units.set("user:devbox-board.service", { active: true, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "board", version: "0.57.0", running: false },
    ]);
  });

  test("Capy Dock installed in the home directory is reported with its version, running while Capy's unit is active", async () => {
    const m = setUp();
    const capy = path.join(m.home, ".capy/bin/capy");
    mkdirSync(path.dirname(capy), { recursive: true });
    writeFileSync(capy, "0.11.0");

    expect(await appsOf(m)).toEqual([
      { id: "capy", version: "0.11.0", running: false },
    ]);

    m.units.set("user:capy-dock.service", { active: true, enabled: true });

    expect(await appsOf(m)).toEqual([
      { id: "capy", version: "0.11.0", running: true },
    ]);
  });

  test("a machine with no app reports an empty list", async () => {
    expect(await appsOf(setUp())).toEqual([]);
  });
});

const FIELDS = {
  name: "edge-7",
  kind: "computer",
  vitals: {
    load: 0.1,
    memory: { used: 1, total: 2 },
    disk: { used: 1, total: 2 },
  },
  trusts: [],
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
};

const machineFrom = (text: string) =>
  fleetSnapshot(
    [{ report: Schema.decodeUnknownSync(Report)(text), receivedAt: NOW }],
    NOW
  ).machines[0];

describe("apps in the snapshot", () => {
  test("pass through to the machine, and a spoke too old to report them shows none", () => {
    const apps: readonly AppStatus[] = [
      { id: "herdr", version: "0.4.1", running: false },
    ];

    expect(machineFrom(JSON.stringify({ ...FIELDS, apps }))?.apps).toEqual(
      apps
    );
    expect(machineFrom(JSON.stringify(FIELDS))?.apps).toEqual([]);
  });

  test("an app this hub does not know still keeps the rest of the report", () => {
    const apps = [{ id: "later-app", version: null, running: true }];

    expect(machineFrom(JSON.stringify({ ...FIELDS, apps }))?.apps).toEqual(
      apps
    );
  });
});
