import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { makeMachine, SELF } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox, withT3 } from "./support/run.ts";

const KEY_A = publicKeyOf(dashedHubKey());
const KEY_B = publicKeyOf(generateKeyPairSync("ed25519").privateKey);

const MachineRecordSchema = Schema.Struct({
  up: Schema.Array(Schema.String),
});

const up = async (m: ReturnType<typeof makeMachine>, ...args: string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const HUB = "https://hub.example.com";
const OTHER_HUB = "https://other-hub.example.com";
const CODE = "made-up-join-code-4711";
const JOIN_TOKEN = "made-up-join-token-0123456789";

const joinFile = (m: ReturnType<typeof makeMachine>) =>
  path.join(m.home, ".config/devbox/hub-join");

const hubThatTakes = (m: ReturnType<typeof makeMachine>) => {
  let spent = false;
  m.answer = (url, request) => {
    if (url !== `${HUB}/api/enroll/take` || request.method !== "POST") {
      return;
    }

    if (spent || request.body !== JSON.stringify({ code: CODE })) {
      return { status: 403, body: '{"error":"spent"}' };
    }

    spent = true;

    return {
      status: 200,
      body: JSON.stringify({ name: "edge-7", token: JOIN_TOKEN }),
    };
  };
};

const unitPath = (m: ReturnType<typeof makeMachine>) =>
  path.join(m.home, ".config/systemd/user/devbox-spoke.service");

const recorded = (m: ReturnType<typeof makeMachine>) =>
  readJson(
    MachineRecordSchema,
    readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
  ).up;

describe("devbox up --spoke", () => {
  test("keeps the spoke running on loopback, and then has nothing to do", async () => {
    const m = makeMachine({ userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    const unit = readFileSync(unitPath(m), "utf-8");
    expect(unit).toContain(
      `ExecStart=${SELF.join(" ")} spoke --host 127.0.0.1 --port 3782\n`
    );
    expect(unit).toContain("KillMode=process\n");
    expect(unit).toContain("SuccessExitStatus=130\n");
    expect(unit).toContain("Restart=always");
    expect(m.units.get("user:devbox-spoke.service")).toEqual({
      active: true,
      enabled: true,
    });
    expect(first.err).toContain(
      "enabled devbox-spoke.service on 127.0.0.1:3782"
    );
    const again = await up(m, "--spoke");
    expect(again.err).toContain("No changes.");
  });

  test("trusts each --trust key, listens on --host, and records the flags for an update", async () => {
    const m = makeMachine({ userBus: true });

    const r = await up(
      m,
      "--spoke",
      "--host",
      "100.64.0.21",
      `--trust=${KEY_A}`,
      `--trust=${KEY_B}`
    );

    expect(r.code).toBe(0);
    expect(readFileSync(unitPath(m), "utf-8")).toContain(
      `spoke --host 100.64.0.21 --port 3782 --trust=${KEY_A} --trust=${KEY_B}\n`
    );
    expect(recorded(m)).toEqual([
      "--data",
      m.home,
      "--port",
      "3773",
      "--base-dir",
      `${m.home}/.t3`,
      "--workspace",
      m.home,
      "--host",
      "100.64.0.21",
      "--name",
      "box-1.example.internal",
      "--channel",
      "nightly",
      "--supervisor",
      "auto",
      "--spoke",
      `--trust=${KEY_A}`,
      `--trust=${KEY_B}`,
    ]);
  });

  test("the recorded flags set the machine up the same way again", async () => {
    const m = makeMachine({ userBus: true });
    await up(
      m,
      "--spoke",
      `--trust=${KEY_A}`,
      "--name",
      "edge-7",
      "--no-setup"
    );
    const again = await up(m, ...recorded(m));
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
  });

  test("another key restarts the spoke with it, beside the one it had", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--spoke", `--trust=${KEY_A}`);
    m.units.set("user:devbox-spoke.service", { active: true, enabled: true });
    const second = await up(m, "--spoke", `--trust=${KEY_B}`);
    expect(second.err).toContain("enabled devbox-spoke.service");
    const unit = readFileSync(unitPath(m), "utf-8");
    expect(unit).toContain(KEY_A);
    expect(unit).toContain(KEY_B);
  });

  test("--no-spoke stops the spoke and removes its unit", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--spoke");
    const second = await up(m, "--no-spoke");
    expect(second.code).toBe(0);
    expect(second.err).toContain("removed devbox-spoke.service");
    expect(existsSync(unitPath(m))).toBe(false);
    expect(m.units.get("user:devbox-spoke.service")).toEqual({
      active: false,
      enabled: false,
    });
    const third = await up(m);
    expect(third.err).toContain("No changes.");
  });

  test("--trust without --spoke is a usage error", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, `--trust=${KEY_A}`);
    expect(r.code).toBe(2);
    expect(r.err).toContain("--trust needs --spoke");
  });

  test("--trust takes only a hub key", async () => {
    const r = await up(
      makeMachine({ userBus: true }),
      "--spoke",
      "--trust",
      "edge-7"
    );

    expect(r.code).not.toBe(0);
    expect(r.err).toContain("devbox hub key");
  });

  test("without systemd it says to run the spoke yourself", async () => {
    const r = await up(makeMachine(), "--spoke");
    expect(r.code).toBe(0);
    expect(r.err).toContain("no systemd here, run `devbox spoke` yourself");
  });

  test("--join trades the code for a join token only its owner can read, and says neither", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);

    const r = await up(
      m,
      "--spoke",
      `--trust=${KEY_A}`,
      "--hub-url",
      `${HUB}/`,
      "--join",
      CODE
    );

    expect(r.code).toBe(0);
    expect(r.err).toContain(`joined the hub at ${HUB} as edge-7`);
    expect(readFileSync(joinFile(m), "utf-8")).toBe(JOIN_TOKEN);
    expect(statSync(joinFile(m)).mode & 0o777).toBe(0o600);

    const unit = readFileSync(unitPath(m), "utf-8");
    expect(unit).toContain(
      `spoke --host 127.0.0.1 --port 3782 --trust=${KEY_A} --hub-url ${HUB} --t3 ${m.home}/.local/bin/t3 --t3-port 3773\n`
    );

    for (const said of [r.out, r.err, unit, JSON.stringify(recorded(m))]) {
      expect(said).not.toContain(JOIN_TOKEN);
      expect(said).not.toContain(CODE);
    }
  });

  test("the same command run twice spends its code once, and the second run changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);
    const flags = ["--spoke", "--hub-url", HUB, "--join", CODE];
    await up(m, ...flags);

    const again = await up(m, ...flags);

    expect(again.code).toBe(0);
    expect(again.err).toContain(`this code already joined the hub at ${HUB}`);
    expect(again.err).toContain("No changes.");
    expect(readFileSync(joinFile(m), "utf-8")).toBe(JOIN_TOKEN);
  });

  test("the code can come in DEVBOX_JOIN instead, so no process list shows it", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);

    const r = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin", DEVBOX_JOIN: CODE },
      ["up", "--spoke", `--trust=${KEY_A}`, "--hub-url", HUB],
      { machine: m }
    );

    expect(r.code).toBe(0);
    expect(r.err).toContain(`joined the hub at ${HUB} as edge-7`);
    expect(readFileSync(joinFile(m), "utf-8")).toBe(JOIN_TOKEN);
    expect(JSON.stringify(recorded(m))).not.toContain(CODE);
  });

  test("the recorded flags carry --hub-url and not --join, so an update runs again cleanly", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);
    await up(
      m,
      "--spoke",
      `--trust=${KEY_A}`,
      "--hub-url",
      HUB,
      "--join",
      CODE
    );

    expect(recorded(m)).toContain("--hub-url");
    expect(recorded(m)).toContain(HUB);
    expect(recorded(m)).not.toContain("--join");

    const again = await up(m, ...recorded(m));
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
    expect(m.requests).toHaveLength(1);
  });

  test("a code the hub refuses fails before anything changes, and saves nothing", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);

    const r = await up(
      m,
      "--spoke",
      "--hub-url",
      HUB,
      "--join",
      "made-up-wrong-code"
    );

    expect(r.code).not.toBe(0);
    expect(r.err).toContain("refused the code");
    expect(r.err).not.toContain("made-up-wrong-code");
    expect(existsSync(joinFile(m))).toBe(false);
    expect(existsSync(unitPath(m))).toBe(false);
  });

  test("--hub-url with no join token saved and no --join says how to join", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, "--spoke", "--hub-url", HUB);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("needs this machine's join token");
    expect(r.err).toContain("--join");
    expect(existsSync(unitPath(m))).toBe(false);
  });

  test("--hub-url reuses a join token saved before", async () => {
    const m = makeMachine({ userBus: true });
    mkdirSync(path.dirname(joinFile(m)), { recursive: true });
    writeFileSync(joinFile(m), JOIN_TOKEN, { mode: 0o600 });
    const r = await up(m, "--spoke", "--hub-url", HUB);
    expect(r.code).toBe(0);
    expect(m.requests).toEqual([]);
  });

  test("one hub's join token is not kept for another hub, and nothing changes", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);
    await up(m, "--spoke", "--hub-url", HUB, "--join", CODE);
    const unit = readFileSync(unitPath(m), "utf-8");
    const flags = recorded(m);

    const r = await up(m, "--spoke", "--hub-url", OTHER_HUB);

    expect(r.code).not.toBe(0);
    expect(r.err).toContain(OTHER_HUB);
    expect(r.err).toContain("--join");
    expect(r.err).not.toContain(JOIN_TOKEN);
    expect(readFileSync(unitPath(m), "utf-8")).toBe(unit);
    expect(recorded(m)).toEqual(flags);
    expect(readFileSync(joinFile(m), "utf-8")).toBe(JOIN_TOKEN);
  });

  test("a join token with no record beside it is the recorded flags' hub's, and no other's", async () => {
    const m = makeMachine({ userBus: true });
    hubThatTakes(m);
    await up(m, "--spoke", "--hub-url", HUB, "--join", CODE);
    rmSync(`${joinFile(m)}-traded`);

    const elsewhere = await up(m, "--spoke", "--hub-url", OTHER_HUB);
    expect(elsewhere.code).not.toBe(0);
    expect(readFileSync(unitPath(m), "utf-8")).not.toContain(OTHER_HUB);

    const same = await up(m, "--spoke", "--hub-url", HUB);
    expect(same.code).toBe(0);
    expect(same.err).toContain("No changes.");

    await up(m, "--spoke");
    const unknown = await up(m, "--spoke", "--hub-url", OTHER_HUB);
    expect(unknown.code).not.toBe(0);
  });

  test("--hub-url needs --spoke, --join needs --hub-url, and the hub is https", async () => {
    const m = makeMachine({ userBus: true });

    const noSpoke = await up(m, "--hub-url", HUB);
    expect(noSpoke.code).toBe(2);
    expect(noSpoke.err).toContain("--hub-url needs --spoke");

    const noHub = await up(m, "--spoke", "--join", CODE);
    expect(noHub.code).toBe(2);
    expect(noHub.err).toContain("--join needs --hub-url");

    const plain = await up(m, "--spoke", "--hub-url", "http://hub.example.com");
    expect(plain.code).not.toBe(0);
    expect(plain.err).toContain("expected an https origin");
    expect(m.requests).toEqual([]);
  });
});
