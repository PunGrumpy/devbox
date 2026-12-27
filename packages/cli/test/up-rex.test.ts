import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import { makeMachine, REX_LOGIN } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, killedAt } from "./support/run.ts";

const INSTALLER = "https://pkgs.superlogical.com/rex/install.sh";
const KEY = "tskey-auth-made-up-0000";

const MachineRecordSchema = Schema.Struct({
  up: Schema.Array(Schema.String),
});

const AppsFileSchema = Schema.Struct({ apps: Schema.Array(Schema.String) });

const up = async (m: FakeMachine, ...args: string[]) =>
  await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["up", ...args], {
    machine: m,
  });

const userRex = (m: FakeMachine) => path.join(m.home, ".local/bin/rex");

const dropIn = (m: FakeMachine) =>
  path.join(m.home, ".config/systemd/user/rex.service.d/devbox.conf");

const keyFile = (m: FakeMachine) =>
  path.join(m.home, ".config/devbox/rex-tailscale-key");

const putKey = (m: FakeMachine) => {
  mkdirSync(path.dirname(keyFile(m)), { recursive: true });
  writeFileSync(keyFile(m), KEY, { mode: 0o600 });
};

const rexCalls = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter(
      (argv) =>
        argv[0]?.split("/").at(-1) === "rex" ||
        argv.includes(INSTALLER) ||
        argv.includes("rex.service") ||
        argv.includes("rex.socket")
    )
    .map((argv) => argv.join(" "));

const reboot = (m: FakeMachine) => {
  m.rex.server = null;
};

const packaged = (m: FakeMachine) => {
  m.binaries.add("rex");
  m.rex.installed = "package";
};

describe("devbox up --rex", () => {
  test("on a fresh systemd box it installs Rex, puts it on the tailnet as <name>-rex, and says how to sign in", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, "--rex", "--name", "edge-7");
    expect(r.code).toBe(0);
    const rex = userRex(m);
    expect(rexCalls(m)).toEqual([
      `curl -fsSL ${INSTALLER}`,
      `${rex} server status --json`,
      "systemctl --user is-enabled rex.socket",
      "systemctl --user is-enabled rex.service",
      `${rex} server tailscale on --hostname edge-7-rex`,
      "systemctl --user cat rex.service",
      `${rex} server status --json`,
    ]);
    expect(m.calls).toContainEqual(["sh", "-s", "--", "--user"]);
    expect(readFileSync(dropIn(m), "utf-8")).toBe(
      `[Service]\nExecStart=\nExecStart=${rex} server run --log-format text --tailscale --tailscale-hostname edge-7-rex\n`
    );
    expect(m.calls).toContainEqual(["systemctl", "--user", "daemon-reload"]);
    expect(r.err).toContain(`sign Rex Server in to Tailscale at ${REX_LOGIN}`);
    expect(
      readJson(
        AppsFileSchema,
        readFileSync(path.join(m.home, ".config/devbox/apps.json"), "utf-8")
      ).apps
    ).toEqual(["rex"]);
    expect(
      readJson(
        MachineRecordSchema,
        readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
      ).up
    ).not.toContain("--rex");
  });

  test("a second run before anyone signs in changes nothing, restarts nothing, and repeats the link", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--rex", "--name", "edge-7");
    const before = m.calls.length;
    const { starts } = m.rex;
    const again = await up(m, "--rex", "--name", "edge-7");
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(rexCalls(m, before)).toEqual([
      `${userRex(m)} server status --json`,
      `${userRex(m)} server status --json`,
    ]);
    expect(m.rex.starts).toBe(starts);
    expect(again.err).toContain(REX_LOGIN);
  });

  test("a run that turned Tailscale on and stopped before the drop-in leaves the drop-in to a later run, whatever one killed in between chose", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) =>
      argv.join(" ") === "systemctl --user cat rex.service"
        ? { code: 1, stdout: "", stderr: "Transport endpoint is not connected" }
        : undefined;

    const stopped = await up(m, "--apps", "rex", "--name", "edge-7");
    expect(stopped.err).toContain("turned on Tailscale in Rex Server");
    expect(existsSync(dropIn(m))).toBe(false);

    m.respond = killedAt((argv) => argv[2] === "disable");
    await up(m, "--remove", "rex", "--name", "edge-7").catch(() => null);
    m.respond = () => {};

    const r = await up(m, "--apps", "rex", "--name", "edge-7");
    expect(r.err).toContain(`wrote ${dropIn(m)}`);
    expect(r.err).not.toContain("turned on Tailscale");
    expect(existsSync(dropIn(m))).toBe(true);

    const again = await up(m, "--apps", "rex", "--name", "edge-7");
    expect(again.err).toContain("No changes.");
  });

  test("the device takes the first label of the machine's name", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--rex");
    expect(rexCalls(m)).toContain(
      `${userRex(m)} server tailscale on --hostname box-1-rex`
    );
  });

  test("a one-time key in ~/.config/devbox/rex-tailscale-key signs Rex in, and devbox never reads it", async () => {
    const m = makeMachine({ userBus: true });
    putKey(m);
    chmodSync(keyFile(m), 0o000);
    const r = await up(m, "--rex", "--name", "edge-7");
    chmodSync(keyFile(m), 0o600);
    expect(r.code).toBe(0);
    expect(rexCalls(m)).toContain(
      `${userRex(m)} server tailscale on --hostname edge-7-rex --auth-key-file ${keyFile(m)}`
    );
    expect(m.rex.server).toEqual({
      tailscale: "running",
      hostname: "edge-7-rex",
    });
    expect(r.err).toContain(
      "edge-7-rex is on the tailnet at https://edge-7-rex.tail1234.ts.net"
    );
    expect(`${r.out}${r.err}`).not.toContain(KEY);
    expect(JSON.stringify(m.calls)).not.toContain(KEY);
    expect([...m.stdin.values()].join("")).not.toContain(KEY);
    expect(readFileSync(dropIn(m), "utf-8")).not.toContain(KEY);
  });

  test("after a reboot Rex starts on the tailnet from the drop-in, and up has nothing to do", async () => {
    const m = makeMachine({ userBus: true });
    putKey(m);
    await up(m, "--rex", "--name", "edge-7");
    reboot(m);
    const before = m.calls.length;
    const again = await up(m, "--rex", "--name", "edge-7");
    expect(again.err).toContain("No changes.");
    expect(m.rex.server).toEqual({
      tailscale: "running",
      hostname: "edge-7-rex",
    });
    expect(
      rexCalls(m, before).some((line) => line.includes("tailscale on"))
    ).toBe(false);
  });

  test("Rex already running on the tailnet is only asked for its status", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--name", "edge-7");
    packaged(m);
    m.units.set("user:rex.socket", { active: true, enabled: true });
    m.rex.enrolled = true;
    m.rex.server = { tailscale: "running", hostname: "edge-7-rex" };
    const r = await up(m, "--rex", "--name", "edge-7");
    expect(r.code).toBe(0);
    expect(r.err).not.toMatch(/✔ .*rex/iu);
    expect(m.rex.starts).toBe(0);
    expect(rexCalls(m)).toEqual([
      "rex server status --json",
      "rex server status --json",
    ]);
    expect(existsSync(dropIn(m))).toBe(false);
  });

  test("Rex from the package gets `rex server install` and a drop-in that runs /usr/bin/rex", async () => {
    const m = makeMachine({ userBus: true });
    packaged(m);
    const r = await up(m, "--rex", "--name", "edge-7");
    expect(r.code).toBe(0);
    expect(rexCalls(m)).toContain("rex server install");
    expect(rexCalls(m).some((line) => line.includes(INSTALLER))).toBe(false);
    expect(m.units.get("user:rex.socket")).toEqual({
      active: true,
      enabled: true,
    });
    expect(readFileSync(dropIn(m), "utf-8")).toBe(
      "[Service]\nExecStart=\nExecStart=/usr/bin/rex server run --log-format text --tailscale --tailscale-hostname edge-7-rex\n"
    );
  });

  test("a drop-in of the user's own that sets ExecStart is left to them, and says what to add", async () => {
    const m = makeMachine({ userBus: true });
    packaged(m);
    const theirs = path.join(path.dirname(dropIn(m)), "override.conf");
    mkdirSync(path.dirname(theirs), { recursive: true });
    writeFileSync(
      theirs,
      "[Service]\nExecStart=\nExecStart=/usr/bin/rex server run --log-format text --block-dir %h/rex-blocks\n"
    );
    const r = await up(m, "--rex", "--name", "edge-7");
    expect(r.code).toBe(0);
    expect(existsSync(dropIn(m))).toBe(false);
    expect(r.err).toContain(
      `${theirs} sets ExecStart, so add --tailscale --tailscale-hostname edge-7-rex there`
    );
  });

  test("without --rex nothing about Rex runs", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m);
    expect(r.code).toBe(0);
    expect(rexCalls(m)).toEqual([]);
    expect(m.rex.installed).toBeNull();
  });

  test("without a systemd user manager it says why and finishes", async () => {
    const m = makeMachine();
    const r = await up(m, "--rex", "--supervisor", "detached");
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "skipped Rex Server: no systemd user manager answers here. Run `rex server start --tailscale --tailscale-hostname box-1-rex` yourself"
    );
    expect(rexCalls(m)).toEqual([]);
  });

  test("off Linux it says why and finishes", async () => {
    const m = makeMachine({ userBus: true, platform: "darwin" });
    const r = await up(m, "--rex");
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "skipped Rex Server: devbox sets it up on Linux, and this is darwin"
    );
    expect(rexCalls(m)).toEqual([]);
  });
});
