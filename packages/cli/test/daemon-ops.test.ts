import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import type { KeyObject } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import {
  actionLogFile,
  appendToActionLog,
  MOST_LOG_FILE_BYTES,
  OLD_LOGS,
} from "@devbox/daemon/action-log.ts";
import { answerer, MOST_LOGGED_A_MINUTE } from "@devbox/daemon/answer.ts";
import { REBOOT_AFTER_MS } from "@devbox/daemon/ops.ts";
import { MAX_BODY_BYTES } from "@devbox/daemon/spoke.ts";
import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import {
  ASKED_TOO_OFTEN,
  BUSY,
  fingerprint,
  KEY_HEADER,
  publicKeyOf,
  ROOT_OPS,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import type { Do, Fields, RootOp } from "@devbox/machine/signed.ts";
import { Down, MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Deferred, Effect, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";

import { spokeReply } from "../src/hub/act.ts";
import { route } from "../src/hub/api.ts";
import type { EdgeHub, Routed } from "../src/hub/api.ts";
import type { Caller, HubRequest } from "../src/hub/login.ts";
import { Calls, relay, signerOf } from "../src/hub/relay.ts";
import type { Line, Signer } from "../src/hub/relay.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { NOT_SET_UP, SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { makeMachine, ok } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { runWith } from "./support/run.ts";
import { NOTHING_SET } from "./support/settings.ts";

const HUB_KEY = generateKeyPairSync("ed25519").privateKey;
const OTHER_KEY = generateKeyPairSync("ed25519").privateKey;
const TRUSTED = publicKeyOf(HUB_KEY);

const ErrorSaid = Schema.Struct({ error: Schema.String });

const JournalSaid = Schema.Struct({
  unit: Schema.String,
  lines: Schema.Array(Schema.String),
  cut: Schema.Boolean,
});

const LogLine = Schema.Struct({
  at: Schema.String,
  op: Schema.String,
  key: Schema.String,
  event: Schema.String,
  status: Schema.optional(Schema.Number),
  said: Schema.optional(Schema.String),
  why: Schema.optional(Schema.String),
  params: Schema.optional(Schema.Unknown),
});

type Answer = ReturnType<typeof answerer>;

const daemonOn = (
  m: FakeMachine,
  ops: readonly RootOp[],
  trust: readonly string[] = [TRUSTED]
) => answerer({ trust, ops, log: actionLogFile(m.base) });

interface Signing {
  readonly action: Do;
  readonly fields?: Fields;
  readonly key?: KeyObject;
}

const signedFor = (answer: Answer, { action, fields, key }: Signing) =>
  Effect.gen(function* () {
    const challenged = yield* answer({ id: "c-1", ask: "challenge" });
    const nonce = "nonce" in challenged ? challenged.nonce : "";

    const signed = signRequest(
      key ?? HUB_KEY,
      new Date(),
      nonce,
      action,
      fields
    );

    return {
      id: "d-1",
      ask: "do",
      body: signed.body,
      key: signed.headers[KEY_HEADER],
      signature: signed.headers[SIGNATURE_HEADER],
    } as const;
  });

const answeredOf = (up: Up) => {
  if (!("status" in up)) {
    throw new Error(`devboxd answered no status: ${JSON.stringify(up)}`);
  }

  return {
    status: up.status,
    text: up.body,
    body: readJson(Schema.Unknown, up.body),
    frame: JSON.stringify(up),
  };
};

const errorOf = (answered: { readonly text: string }) =>
  readJson(ErrorSaid, answered.text).error;

const askFor = (answer: Answer, signing: Signing) =>
  Effect.map(Effect.flatMap(signedFor(answer, signing), answer), answeredOf);

const ask = async (m: FakeMachine, answer: Answer, signing: Signing) => {
  const { value } = await runWith(m, askFor(answer, signing));

  return value;
};

const logOf = (m: FakeMachine) => {
  const text = readFileSync(actionLogFile(m.base), "utf-8");

  return text
    .trim()
    .split("\n")
    .map((line) => readJson(LogLine, line));
};

const eventsOnceDone: (
  m: FakeMachine,
  count: number,
  tries?: number
) => Promise<readonly string[]> = async (m, count, tries = 100) => {
  if (logOf(m).length >= count || tries <= 0) {
    return logOf(m).map(({ event }) => event);
  }

  await Bun.sleep(10);

  return await eventsOnceDone(m, count, tries - 1);
};

const commandsOf = (m: FakeMachine, first: string, then?: string) =>
  m.calls.filter(
    (argv) => argv[0] === first && (then === undefined || argv[1] === then)
  );

const KEY_PRINT = fingerprint(TRUSTED);

const running = (m: FakeMachine, ...units: readonly string[]) => {
  for (const unit of units) {
    m.units.set(`system:${unit}`, { active: true, enabled: true });
  }
};

const stateRead = (unit: string) => [
  "systemctl",
  "show",
  "--property=ActiveState,SubState,Type",
  "--",
  unit,
];

const CHANGES_A_UNIT = new Set(["restart", "try-restart", "start"]);

const changesOf = (m: FakeMachine) =>
  m.calls.filter(
    (argv) => argv[0] === "systemctl" && CHANGES_A_UNIT.has(argv[1] ?? "")
  );

describe("devboxd asked for an op by a hub it trusts", () => {
  test("restarts a unit that runs with systemctl try-restart by argv, once its line is in the action log, and logs how it went", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    let logged = "";
    m.respond = (argv) => {
      if (argv[0] === "systemctl" && argv[1] === "try-restart") {
        logged = readFileSync(actionLogFile(m.base), "utf-8");
      }
    };

    const answered = await ask(m, daemonOn(m, ["restart-unit"]), {
      action: "restart-unit",
      fields: { unit: "nginx.service" },
    });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 200,
      body: { restarted: "nginx.service" },
    });
    expect(commandsOf(m, "systemctl")).toEqual([
      stateRead("nginx.service"),
      ["systemctl", "try-restart", "--", "nginx.service"],
    ]);
    expect(m.units.get("system:nginx.service")?.active).toBe(true);
    expect(readJson(LogLine, logged)).toMatchObject({
      event: "asked",
      op: "restart-unit",
      key: KEY_PRINT,
      params: { unit: "nginx.service" },
    });
    expect(logOf(m)).toMatchObject([
      { event: "asked", op: "restart-unit" },
      { event: "answered", op: "restart-unit", key: KEY_PRINT, status: 200 },
    ]);
    expect(Number.isNaN(Date.parse(logOf(m)[0]?.at ?? ""))).toBe(false);
  });

  test("keeps its action log readable by root alone, in a directory only root opens", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    await ask(m, daemonOn(m, ["restart-unit"]), {
      action: "restart-unit",
      fields: { unit: "nginx.service" },
    });

    const file = actionLogFile(m.base);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
  });

  test("says when a restart fails, and keeps systemctl's words in its log, not in its answer", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "app.service");
    m.respond = (argv) =>
      argv[1] === "try-restart"
        ? {
            code: 1,
            stdout: "",
            stderr:
              "Job for app.service failed because the control process exited with error code.\n",
          }
        : undefined;

    const answered = await ask(m, daemonOn(m, ["restart-unit"]), {
      action: "restart-unit",
      fields: { unit: "app.service" },
    });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 502,
      body: { error: "systemctl could not restart that unit" },
    });
    expect(logOf(m).at(-1)).toMatchObject({
      event: "answered",
      status: 502,
      said: "Job for app.service failed because the control process exited with error code.",
    });
  });

  test("a restart systemctl does not finish in time: 504 saying systemd may still be at it, not that it failed", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "slow.service");
    m.respond = (argv) =>
      argv[1] === "try-restart"
        ? { code: TIMED_OUT, stdout: "", stderr: "" }
        : undefined;

    const answered = await ask(m, daemonOn(m, ["restart-unit"]), {
      action: "restart-unit",
      fields: { unit: "slow.service" },
    });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 504,
      body: {
        error:
          "systemctl did not finish the restart in time, and systemd may still be working on it",
      },
    });
  });
});

const notRunningSaid = (unit: string) =>
  `devboxd does not see ${unit} running a process or failed, and it restarts only a service that runs one or that failed`;

describe("devboxd asked to restart a unit this machine does not run", () => {
  const NOT_RUNNING = [
    "systemd-poweroff.service",
    "systemd-reboot.service",
    "systemd-halt.service",
    "systemd-kexec.service",
    "apt-daily-upgrade.service",
    "modprobe@x.service",
  ] as const;

  for (const unit of NOT_RUNNING) {
    test(`${unit}, which no machine runs until it is started: 409, and starts nothing`, async () => {
      const m = makeMachine({ uid: 0, systemd: true });

      const answered = await ask(m, daemonOn(m, ["restart-unit"]), {
        action: "restart-unit",
        fields: { unit },
      });

      expect({ status: answered.status, body: answered.body }).toEqual({
        status: 409,
        body: { error: notRunningSaid(unit) },
      });
      expect(changesOf(m)).toEqual([]);
      expect(logOf(m)).toMatchObject([
        { event: "asked" },
        {
          event: "answered",
          status: 409,
          said: `ran nothing, since systemctl did not say ${unit}'s ActiveState, SubState and Type`,
        },
      ]);
    });
  }

  test("a unit whose state systemctl cannot say, or says in time: 409, and starts nothing", async () => {
    const failing = [
      { code: 1, stdout: "", stderr: "Failed to connect to bus\n" },
      { code: TIMED_OUT, stdout: "", stderr: "" },
      { code: 0, stdout: "", stderr: "" },
    ];

    const machines = failing.map((ran) => {
      const m = makeMachine({ uid: 0, systemd: true });
      running(m, "nginx.service");
      m.respond = (argv) => (argv[1] === "show" ? ran : undefined);

      return m;
    });

    const answered = await Promise.all(
      machines.map(
        async (m) =>
          await ask(m, daemonOn(m, ["restart-unit"]), {
            action: "restart-unit",
            fields: { unit: "nginx.service" },
          })
      )
    );

    expect(answered.map(({ status }) => status)).toEqual([409, 409, 409]);
    expect(machines.flatMap(changesOf)).toEqual([]);
  });
});

const restartOn = async (m: FakeMachine, unit: string) =>
  await ask(m, daemonOn(m, ["restart-unit"]), {
    action: "restart-unit",
    fields: { unit },
  });

const showing = (m: FakeMachine, printed: string) => {
  m.respond = (argv) => (argv[1] === "show" ? ok(printed) : undefined);
};

describe("devboxd asked to restart a oneshot unit, which is a job and not a service", () => {
  const ONESHOTS = [
    [
      "apt-daily-upgrade.service",
      { active: false, failed: true },
      "failed (failed)",
    ],
    [
      "systemd-tmpfiles-setup.service",
      { active: true, sub: "exited" },
      "active (exited)",
    ],
  ] as const;

  for (const [unit, state, said] of ONESHOTS) {
    test(`${unit}, ${said}: 409 saying it runs no one-off jobs, and runs nothing`, async () => {
      const m = makeMachine({ uid: 0, systemd: true });
      m.units.set(`system:${unit}`, {
        ...state,
        enabled: true,
        type: "oneshot",
      });

      const answered = await restartOn(m, unit);

      expect({ status: answered.status, body: answered.body }).toEqual({
        status: 409,
        body: {
          error: `${unit} is a one-off job, Type=oneshot, and a hub restarts services and runs no one-off jobs`,
        },
      });
      expect(changesOf(m)).toEqual([]);
      expect(m.units.get(`system:${unit}`)?.active).toBe(state.active);
      expect(logOf(m).at(-1)).toMatchObject({
        event: "answered",
        status: 409,
        said: `ran nothing, since ${unit} was ${said}, Type=oneshot`,
      });
    });
  }
});

describe("devboxd restarting a service that runs a process, or one that failed", () => {
  test("user@1000.service, which runs that user's own systemd while they are logged in or linger: try-restart", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.units.set("system:user@1000.service", {
      active: true,
      enabled: false,
      type: "notify-reload",
    });

    const answered = await restartOn(m, "user@1000.service");

    expect(answered.status).toBe(200);
    expect(changesOf(m)).toEqual([
      ["systemctl", "try-restart", "--", "user@1000.service"],
    ]);
  });

  test("one systemd waits to start again after it crashed, activating (auto-restart): try-restart", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    showing(m, "ActiveState=activating\nSubState=auto-restart\nType=exec\n");

    const answered = await restartOn(m, "crashy.service");

    expect(answered.status).toBe(200);
    expect(changesOf(m)).toEqual([
      ["systemctl", "try-restart", "--", "crashy.service"],
    ]);
    expect(logOf(m).at(-1)?.said).toBe(
      "ran systemctl try-restart, since crashy.service was activating (auto-restart), Type=exec"
    );
  });

  test("a failed notify service: restart, and it runs again", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.units.set("system:crashy.service", {
      active: false,
      enabled: true,
      failed: true,
      type: "notify",
    });

    const answered = await restartOn(m, "crashy.service");

    expect(answered.status).toBe(200);
    expect(changesOf(m)).toEqual([
      ["systemctl", "restart", "--", "crashy.service"],
    ]);
    expect(m.units.get("system:crashy.service")?.active).toBe(true);
    expect(logOf(m).at(-1)?.said).toBe(
      "ran systemctl restart, since crashy.service was failed (failed), Type=notify"
    );
  });

  test("systemctl saying its lines in another order: still restarts it", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "app.service");
    showing(m, "Type=exec\nSubState=running\nActiveState=active\n");

    const answered = await restartOn(m, "app.service");

    expect(answered.status).toBe(200);
    expect(changesOf(m)).toEqual([
      ["systemctl", "try-restart", "--", "app.service"],
    ]);
  });

  test("systemctl leaving out its type or sub-state, or saying one empty: 409 as a unit it cannot read, and runs nothing", async () => {
    const machines = [
      "ActiveState=active\nSubState=running\n",
      "ActiveState=active\nSubState=running\nType=\n",
      "ActiveState=active\nType=simple\n",
      "ActiveState=active\nSubState=\nType=simple\n",
    ].map((printed) => {
      const m = makeMachine({ uid: 0, systemd: true });
      running(m, "app.service");
      showing(m, printed);

      return m;
    });

    const answered = await Promise.all(
      machines.map(async (m) => await restartOn(m, "app.service"))
    );

    expect(answered.map(({ status, body }) => ({ status, body }))).toEqual(
      machines.map(() => ({
        status: 409,
        body: { error: notRunningSaid("app.service") },
      }))
    );
    expect(machines.flatMap(changesOf)).toEqual([]);
    expect(machines.map((m) => logOf(m).at(-1)?.said)).toEqual(
      machines.map(
        () =>
          "ran nothing, since systemctl did not say app.service's ActiveState, SubState and Type"
      )
    );
  });
});

describe("devboxd asked to restart a unit that runs no process and has not failed", () => {
  test("rc-local.service, Type=forking with RemainAfterExit=yes, active (exited) once booted: 409, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.units.set("system:rc-local.service", {
      active: true,
      enabled: true,
      type: "forking",
      sub: "exited",
    });

    const answered = await restartOn(m, "rc-local.service");

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 409,
      body: { error: notRunningSaid("rc-local.service") },
    });
    expect(changesOf(m)).toEqual([]);
    expect(logOf(m).at(-1)).toMatchObject({
      event: "answered",
      status: 409,
      said: "ran nothing, since rc-local.service was active (exited), Type=forking",
    });
  });

  const BETWEEN = [
    ["activating", "start", "notify"],
    ["activating", "start-pre", "simple"],
    ["activating", "auto-restart-queued", "simple"],
    ["reloading", "reload", "notify-reload"],
    ["deactivating", "stop-sigterm", "simple"],
    ["inactive", "dead", "simple"],
  ] as const;

  for (const [state, sub, type] of BETWEEN) {
    test(`a ${type} unit ${state} (${sub}): 409, and runs nothing`, async () => {
      const m = makeMachine({ uid: 0, systemd: true });
      showing(m, `ActiveState=${state}\nSubState=${sub}\nType=${type}\n`);

      const answered = await restartOn(m, "app.service");

      expect({ status: answered.status, body: answered.body }).toEqual({
        status: 409,
        body: { error: notRunningSaid("app.service") },
      });
      expect(changesOf(m)).toEqual([]);
      expect(logOf(m).at(-1)?.said).toBe(
        `ran nothing, since app.service was ${state} (${sub}), Type=${type}`
      );
    });
  }
});

describe("devboxd refuses", () => {
  test("a request with no signature: 401, and logs and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, [...ROOT_OPS]);

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        const down = yield* signedFor(answer, {
          action: "restart-unit",
          fields: { unit: "nginx.service" },
        });

        return answeredOf(yield* answer({ ...down, signature: "" }));
      })
    );

    expect({ status: value.status, body: value.body }).toEqual({
      status: 401,
      body: { error: "the request is not signed" },
    });
    expect(m.calls).toEqual([]);
  });

  test("a signature that does not match the body: 401, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, [...ROOT_OPS]);

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        const down = yield* signedFor(answer, {
          action: "restart-unit",
          fields: { unit: "nginx.service" },
        });

        return answeredOf(
          yield* answer({
            ...down,
            body: down.body.replace("nginx.service", "sshd.service"),
          })
        );
      })
    );

    expect({ status: value.status, body: value.body }).toEqual({
      status: 401,
      body: { error: "the signature does not match" },
    });
    expect(m.calls).toEqual([]);
  });

  test("a key it does not trust, or any key when it trusts none: 403, as the spoke does, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const stranger = await ask(m, daemonOn(m, [...ROOT_OPS]), {
      action: "reboot",
      key: OTHER_KEY,
    });

    const trustsNone = await ask(m, daemonOn(m, [...ROOT_OPS], []), {
      action: "reboot",
    });

    for (const answered of [stranger, trustsNone]) {
      expect({ status: answered.status, body: answered.body }).toEqual({
        status: 403,
        body: { error: "this spoke does not trust that key" },
      });
    }

    expect(m.calls).toEqual([]);
  });

  test("a request sent again with the nonce it already took: 401, and the op runs once", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    const answer = daemonOn(m, ["restart-unit"]);

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        const down = yield* signedFor(answer, {
          action: "restart-unit",
          fields: { unit: "nginx.service" },
        });

        const first = answeredOf(yield* answer(down));
        const again = answeredOf(yield* answer({ ...down, id: "d-2" }));

        return [first.status, again] as const;
      })
    );

    const [first, again] = value;
    expect(first).toBe(200);
    expect({ status: again.status, body: again.body }).toEqual({
      status: 401,
      body: {
        error: "this spoke did not hand out that nonce, or already took it",
      },
    });
    expect(commandsOf(m, "systemctl", "try-restart")).toHaveLength(1);
  });

  test("an op its daemon.json leaves out: 403 naming the op, logged with the key, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const answered = await ask(m, daemonOn(m, ["journal"]), {
      action: "reboot",
    });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 403,
      body: { error: "this machine does not allow reboot" },
    });
    expect(m.calls).toEqual([]);
    expect(logOf(m)).toMatchObject([
      {
        event: "refused",
        op: "reboot",
        key: KEY_PRINT,
        status: 403,
        why: "this machine does not allow reboot",
      },
    ]);
  });

  test("an op its table does not hold is the workspace's, and on a machine that names no workspace: 409, logged as refused, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const answered = await ask(m, daemonOn(m, [...ROOT_OPS]), {
      action: "update",
    });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 409,
      body: {
        error:
          "this machine names no workspace user, and devboxd does not do that itself",
      },
    });
    expect(m.calls).toEqual([]);
    expect(m.detached).toEqual([]);
    expect(logOf(m)).toMatchObject([
      {
        event: "refused",
        op: "update",
        key: KEY_PRINT,
        status: 409,
        why: "this machine names no workspace user, and devboxd does not do that itself",
      },
    ]);
  });

  test("a body longer than any signed request: 413 before it checks a signature, and logs and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, [...ROOT_OPS]);

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        const down = yield* signedFor(answer, {
          action: "restart-unit",
          fields: { unit: "nginx.service" },
        });

        return answeredOf(
          yield* answer({
            ...down,
            body: `${down.body}${" ".repeat(MAX_BODY_BYTES)}`,
            signature: "",
          })
        );
      })
    );

    expect({ status: value.status, body: value.body }).toEqual({
      status: 413,
      body: { error: "a signed request is not that long" },
    });
    expect(m.calls).toEqual([]);
    expect(existsSync(actionLogFile(m.base))).toBe(false);
  });

  const BAD_UNITS = [
    ["-f", "a unit is a name"],
    ["--no-block", "a unit is a name"],
    ["a b.service", "a unit is a name"],
    ["../x.service", "a unit is a name"],
    ["/etc/x.service", "a unit is a name"],
    ["x.service;reboot", "a unit is a name"],
    ["$(reboot).service", "a unit is a name"],
    ["x.socket", "a unit is a name"],
    ["", "a unit is a name"],
    ["devboxd.service", "restarting devboxd.service would cut off"],
    ["devbox-updates.service", "restarting devbox-updates.service would stop"],
  ] as const;

  for (const [unit, says] of BAD_UNITS) {
    test(`a restart of ${JSON.stringify(unit)}: 400, and runs nothing`, async () => {
      const m = makeMachine({ uid: 0, systemd: true });

      const answered = await ask(m, daemonOn(m, ["restart-unit"]), {
        action: "restart-unit",
        fields: { unit },
      });

      expect(answered.status).toBe(400);
      expect(errorOf(answered)).toStartWith(says);
      expect(m.calls).toEqual([]);
      expect(logOf(m)).toMatchObject([{ event: "refused", status: 400 }]);
    });
  }

  test("a journal read of a bad unit, or of 0 or 501 lines: 400, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, ["journal"]);

    const answered = await Promise.all(
      [
        { unit: "-f", lines: "10" },
        { unit: "nginx.service", lines: "501" },
        { unit: "nginx.service", lines: "0" },
        { unit: "nginx.service", lines: "1e2" },
        { unit: "nginx.service" },
      ].map(
        async (fields) => await ask(m, answer, { action: "journal", fields })
      )
    );

    expect(answered.map((a) => [a.status, errorOf(a)])).toEqual([
      [
        400,
        "a unit is a name that ends in .service, of letters, digits and @ _ . : -, starting with a letter or digit",
      ],
      [400, "a journal read asks for 1 to 500 lines"],
      [400, "a journal read asks for 1 to 500 lines"],
      [400, "a journal read asks for 1 to 500 lines"],
      [400, "a journal read asks for 1 to 500 lines"],
    ]);
    expect(m.calls).toEqual([]);
  });

  test("any op when its action log cannot be written: 500, and runs nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    mkdirSync(path.join(m.base, "var", "log"), { recursive: true });
    writeFileSync(path.join(m.base, "var", "log", "devbox"), "not a dir\n");

    const answered = await ask(m, daemonOn(m, ["restart-unit"]), {
      action: "restart-unit",
      fields: { unit: "nginx.service" },
    });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 500,
      body: {
        error: "devboxd could not write its action log, so it ran nothing",
      },
    });
    expect(m.calls).toEqual([]);
  });
});

const restartAsked = async (m: FakeMachine) =>
  await ask(m, daemonOn(m, ["restart-unit"]), {
    action: "restart-unit",
    fields: { unit: "nginx.service" },
  });

const LOG_REFUSED = {
  status: 500,
  body: {
    error: "devboxd could not write its action log, so it ran nothing",
  },
};

describe("devboxd's answer cut off while its op runs", () => {
  test("still ends with the asked line and the answered line in its log", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    const answer = daemonOn(m, ["restart-unit"]);

    await runWith(
      m,
      Effect.gen(function* () {
        const reached = yield* Deferred.make<boolean>();
        const gate = yield* Deferred.make<boolean>();

        const held: Host["Service"] = {
          ...m.host,
          run: (argv, options) =>
            argv[1] === "try-restart"
              ? Deferred.succeed(reached, true).pipe(
                  Effect.andThen(Deferred.await(gate)),
                  Effect.andThen(m.host.run(argv, options))
                )
              : m.host.run(argv, options),
        };

        const down = yield* signedFor(answer, {
          action: "restart-unit",
          fields: { unit: "nginx.service" },
        });

        const answering = yield* Effect.forkChild(
          answer(down).pipe(Effect.provideService(Host, held))
        );

        yield* Deferred.await(reached);

        const interrupting = yield* Effect.forkChild(
          Fiber.interrupt(answering)
        );

        yield* Deferred.succeed(gate, true);
        yield* Fiber.join(interrupting);
      })
    );

    expect(logOf(m)).toMatchObject([
      { event: "asked", op: "restart-unit" },
      { event: "answered", op: "restart-unit", status: 200 },
    ]);
    expect(changesOf(m)).toEqual([
      ["systemctl", "try-restart", "--", "nginx.service"],
    ]);
  });
});

describe("devboxd's action log, under a hub that asks without end", () => {
  test("takes so many requests a minute from a key, and more once it has passed, and always a leave", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const answer = answerer({
      trust: [TRUSTED, publicKeyOf(OTHER_KEY)],
      ops: [],
      log: actionLogFile(m.base),
      untrust: () => Effect.succeed(Option.some([])),
    });

    const refused = { action: "reboot" } as const satisfies Signing;

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.now());

        for (let i = 0; i < MOST_LOGGED_A_MINUTE; i += 1) {
          yield* askFor(answer, refused);
        }

        const over = yield* askFor(answer, refused);
        const lines = logOf(m).length;
        const other = yield* askFor(answer, { ...refused, key: OTHER_KEY });
        yield* TestClock.adjust("1 minute");
        const later = yield* askFor(answer, refused);

        for (let i = 0; i < MOST_LOGGED_A_MINUTE; i += 1) {
          yield* askFor(answer, refused);
        }

        const left = yield* askFor(answer, { action: "leave" });

        return { over, lines, other, later, left };
      }).pipe(Effect.provide(TestClock.layer()))
    );

    expect(value.over.status).toBe(429);
    expect(value.lines).toBe(MOST_LOGGED_A_MINUTE);
    expect(value.other.status).toBe(403);
    expect(value.later.status).toBe(403);
    expect(value.left.status).toBe(200);
  });

  test("takes every secret of a long .env, every log read and every read of the workspace, however many come in a minute", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, []);

    const asked = [
      { action: "project-secret" },
      { action: "project-log" },
      { action: "log" },
    ] as const satisfies readonly Signing[];

    const { value } = await runWith(
      m,
      Effect.forEach(asked, (signing) =>
        Effect.forEach(Array.from({ length: 2 * MOST_LOGGED_A_MINUTE }), () =>
          askFor(answer, signing)
        )
      )
    );

    expect(
      value.map((answers) => [...new Set(answers.map(({ status }) => status))])
    ).toEqual([[403], [403], [409]]);
  });

  test("puts a full log aside, keeps the newest few, and loses no line of what is written at once", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const file = actionLogFile(m.base);
    const line = `${"x".repeat(1024 * 1024 - 1)}\n`;
    const count = (MOST_LOG_FILE_BYTES / line.length) * 2 + 1;

    await runWith(
      m,
      Effect.forEach(
        Array.from({ length: count }),
        () => appendToActionLog(file, line),
        { concurrency: "unbounded" }
      )
    );

    const sizes = readdirSync(path.dirname(file))
      .toSorted()
      .map((name) => [
        name,
        statSync(path.join(path.dirname(file), name)).size,
      ]);

    expect(sizes).toEqual([
      ["actions.log", line.length],
      ["actions.log.1", MOST_LOG_FILE_BYTES],
      ["actions.log.2", MOST_LOG_FILE_BYTES],
    ]);

    for (let nth = 1; nth <= OLD_LOGS; nth += 1) {
      writeFileSync(`${file}.${nth}`, `old ${nth}`);
    }

    truncateSync(file, MOST_LOG_FILE_BYTES);
    await runWith(m, appendToActionLog(file, "new\n"));

    expect(readFileSync(file, "utf-8")).toBe("new\n");
    expect(
      Array.from({ length: OLD_LOGS - 1 }, (_, i) =>
        readFileSync(`${file}.${i + 2}`, "utf-8")
      )
    ).toEqual(["old 1", "old 2", "old 3"]);
    expect(existsSync(`${file}.${OLD_LOGS + 1}`)).toBe(false);
  });
});

describe("devboxd's action log, checked before each write", () => {
  test("a directory already there with mode 0755 ends 0700, and a log with 0644 ends 0600", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    const file = actionLogFile(m.base);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
    chmodSync(path.dirname(file), 0o755);
    writeFileSync(file, "", { mode: 0o644 });
    chmodSync(file, 0o644);

    const answered = await restartAsked(m);

    expect(answered.status).toBe(200);
    expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  test("a log that is a link: 500, nothing runs, and what it points at is untouched", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    const file = actionLogFile(m.base);
    const target = path.join(m.base, "etc", "made-up-target");
    writeFileSync(target, "kept as it was\n", { mode: 0o644 });
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    symlinkSync(target, file);

    const answered = await restartAsked(m);

    expect({ status: answered.status, body: answered.body }).toEqual(
      LOG_REFUSED
    );
    expect(m.calls).toEqual([]);
    expect(readFileSync(target, "utf-8")).toBe("kept as it was\n");
    expect(statSync(target).mode & 0o777).toBe(0o644);
  });

  test("a log directory that is a link: 500, nothing runs, and nothing is written where it points", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    const file = actionLogFile(m.base);
    const target = path.join(m.base, "etc", "made-up-dir");
    mkdirSync(target, { mode: 0o755 });
    chmodSync(target, 0o755);
    mkdirSync(path.dirname(path.dirname(file)), { recursive: true });
    symlinkSync(target, path.dirname(file));

    const answered = await restartAsked(m);

    expect({ status: answered.status, body: answered.body }).toEqual(
      LOG_REFUSED
    );
    expect(m.calls).toEqual([]);
    expect(readdirSync(target)).toEqual([]);
    expect(statSync(target).mode & 0o777).toBe(0o755);
  });
});

describe("devboxd reading a unit's journal", () => {
  test("runs journalctl by argv for the lines asked and the 500 before them, and answers them, keeping their text out of its log", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const printed =
      "2026-12-10T09:00:01+0000 edge-7 nginx[812]: started\n2026-12-10T09:00:02+0000 edge-7 nginx[812]: made-up-secret-in-journal\n";

    m.respond = (argv) => (argv[0] === "journalctl" ? ok(printed) : undefined);

    const answered = await ask(m, daemonOn(m, ["journal"]), {
      action: "journal",
      fields: { unit: "nginx.service", lines: "50" },
    });

    expect(m.calls).toEqual([
      [
        "journalctl",
        "-u",
        "nginx.service",
        "-n",
        "550",
        "--no-pager",
        "-o",
        "short-iso",
      ],
    ]);
    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 200,
      body: {
        unit: "nginx.service",
        lines: printed.trimEnd().split("\n"),
        cut: false,
      },
    });
    expect(readFileSync(actionLogFile(m.base), "utf-8")).not.toContain(
      "made-up-secret-in-journal"
    );
    expect(logOf(m)[0]).toMatchObject({
      event: "asked",
      params: { unit: "nginx.service", lines: 50 },
    });
  });

  test("larger than a frame holds, answers its newest lines cut to fit, and says it cut them", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const lines = Array.from(
      { length: 500 },
      (_, i) =>
        `2026-12-10T09:00:00+0000 edge-7 app[1]: "line ${i}" ${"\\x".repeat(40)}`
    );

    const long = `2026-12-10T09:00:00+0000 edge-7 app[1]: ${"y".repeat(5000)}`;
    m.respond = (argv) =>
      argv[0] === "journalctl"
        ? ok(`${[...lines, long].join("\n")}\n`)
        : undefined;

    const answered = await ask(m, daemonOn(m, ["journal"]), {
      action: "journal",
      fields: { unit: "app.service", lines: "500" },
    });

    const read = readJson(JournalSaid, answered.text);
    expect(answered.status).toBe(200);
    expect(read.cut).toBe(true);
    expect(read.lines.length).toBeGreaterThan(0);
    expect(read.lines.length).toBeLessThan(501);
    expect(read.lines.at(-1)).toBe(long.slice(0, 1000));
    expect(read.lines.at(-2)).toBe(lines.at(-1));
    expect(new TextEncoder().encode(answered.frame).length).toBeLessThanOrEqual(
      MAX_FRAME_BYTES
    );
  });
});

const updatesOn = (m: FakeMachine) => {
  m.respond = (argv) => {
    if (argv[0] === "systemd-run") {
      m.units.set("system:devbox-updates.service", {
        active: true,
        enabled: false,
      });

      return ok();
    }
  };

  return daemonOn(m, ["updates"]);
};

describe("devboxd installing security updates", () => {
  test("on apt, starts unattended-upgrade in a unit of its own and answers that it started", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.binaries.add("apt-get");
    m.binaries.add("unattended-upgrade");

    const answered = await ask(m, updatesOn(m), { action: "updates" });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 202,
      body: { started: "devbox-updates.service" },
    });
    expect(commandsOf(m, "systemd-run")).toEqual([
      [
        "systemd-run",
        "--unit=devbox-updates.service",
        "--description=Security updates a devbox hub asked for",
        "--collect",
        "--quiet",
        "--setenv=DEBIAN_FRONTEND=noninteractive",
        "--",
        "unattended-upgrade",
      ],
    ]);
  });

  test("on apt without unattended-upgrade: 409 saying so, and starts nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.binaries.add("apt-get");

    const answered = await ask(m, updatesOn(m), { action: "updates" });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 409,
      body: {
        error:
          "unattended-upgrade is not installed, so devboxd installs no security updates here",
      },
    });
    expect(commandsOf(m, "systemd-run")).toEqual([]);
  });

  test("on dnf, starts dnf's security upgrade", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.binaries.add("dnf");

    const answered = await ask(m, updatesOn(m), { action: "updates" });

    expect(answered.status).toBe(202);
    expect(commandsOf(m, "systemd-run")[0]?.slice(-5)).toEqual([
      "--",
      "dnf",
      "-y",
      "upgrade",
      "--security",
    ]);
  });

  test("on a machine with neither apt nor dnf: 409 saying so", async () => {
    const m = makeMachine({ uid: 0, systemd: true });

    const answered = await ask(m, updatesOn(m), { action: "updates" });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 409,
      body: {
        error:
          "this machine has neither apt nor dnf, so devboxd installs no security updates here",
      },
    });
  });

  test("a second while the first still runs: 409, and starts nothing more", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.binaries.add("dnf");
    const answer = updatesOn(m);

    const first = await ask(m, answer, { action: "updates" });
    const second = await ask(m, answer, { action: "updates" });

    expect(first.status).toBe(202);
    expect({ status: second.status, body: second.body }).toEqual({
      status: 409,
      body: { error: "security updates already run on this machine" },
    });
    expect(commandsOf(m, "systemd-run")).toHaveLength(1);
  });
});

describe("devboxd asked for security updates when it cannot tell whether they run", () => {
  test("systemctl says no state in time: refused, and starts nothing", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.binaries.add("dnf");
    const answer = updatesOn(m);
    const started = m.respond;
    m.respond = (argv) =>
      argv[1] === "show"
        ? { code: TIMED_OUT, stdout: "", stderr: "" }
        : started(argv);

    const answered = await ask(m, answer, { action: "updates" });

    expect({ status: answered.status, body: answered.body }).toEqual({
      status: 502,
      body: {
        error:
          "systemctl did not say whether security updates already run, so devboxd started none",
      },
    });
    expect(commandsOf(m, "systemd-run")).toEqual([]);
    expect(
      m.runs.find(({ argv }) => argv[1] === "show")?.timeoutMs
    ).toBeGreaterThan(0);
  });
});

describe("devboxd asked to reboot", () => {
  test("answers first, and asks systemd to reboot a moment later", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, ["reboot"]);
    const reboots = () => commandsOf(m, "systemctl", "reboot").length;

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.now());
        const answered = yield* askFor(answer, { action: "reboot" });
        const atAnswer = reboots();
        yield* TestClock.adjust(REBOOT_AFTER_MS - 1);
        const before = reboots();
        yield* TestClock.adjust(1);
        yield* Effect.sleep(0);

        return { answered, atAnswer, before };
      }).pipe(Effect.provide(TestClock.layer()))
    );

    expect({
      status: value.answered.status,
      body: value.answered.body,
    }).toEqual({ status: 202, body: { rebooting: true } });
    expect([value.atAnswer, value.before]).toEqual([0, 0]);
    expect(commandsOf(m, "systemctl")).toEqual([["systemctl", "reboot"]]);
    expect(await eventsOnceDone(m, 3)).toEqual(["asked", "answered", "after"]);
  });
});

const NOW = Date.now();

const SIGNER: Signer = Option.getOrThrow(
  signerOf(HUB_KEY.export({ format: "pem", type: "pkcs8" }))
);

const request = (
  method: string,
  url: string,
  caller: Caller,
  body: string | null = ""
) => ({ method, url, caller, body, headers: {} }) satisfies HubRequest;

const daemonMachine = {
  name: "edge-7",
  latest: {
    receivedAt: NOW,
    report: {
      name: "edge-7",
      trusts: [SIGNER.fingerprint],
      kind: "computer",
      vitals: {
        load: 0.12,
        memory: { used: 5_100_000_000, total: 16_000_000_000 },
        disk: { used: 61, total: 100 },
        cpu: 23.5,
        network: { received: 48_000, sent: 3200 },
      },
      t3: null,
      platform: null,
      links: [],
      tailnet: null,
    },
  },
} satisfies Attachment;

const hubWith = () =>
  ({
    settings: NOTHING_SET,
    attachments: () => [daemonMachine],
    sealed: false,
    saved: { tunnels: {}, cloudflare: null },
    kv: memoryKv(),
    now: NOW,
    signer: SIGNER,
  }) satisfies EdgeHub;

const routed = (method: string, url: string, body: string | null = "") =>
  route(request(method, url, SIGNED_IN, body), hubWith());

const replied = (r: Routed) =>
  "status" in r
    ? { status: r.status, body: readJson(Schema.Unknown, String(r.body)) }
    : r;

const refusing = (status: number, error: string) =>
  Option.some({ status, body: JSON.stringify({ error }) });

const pageGets = (
  action: Parameters<typeof spokeReply>[0],
  status: number,
  error: string
) => {
  const reply = spokeReply(action, "edge-7", refusing(status, error));

  return {
    status: reply.status,
    error: readJson(ErrorSaid, String(reply.body)).error,
  };
};

describe("a hub asking a machine for an op", () => {
  test("signs a restart, a reboot, security updates and a journal read for the machine, with what each names", () => {
    expect(
      routed(
        "POST",
        "/api/machines/edge-7/restart-unit",
        JSON.stringify({ unit: "nginx.service" })
      )
    ).toMatchObject({
      relay: { action: "restart-unit", fields: { unit: "nginx.service" } },
    });
    expect(routed("POST", "/api/machines/edge-7/reboot")).toMatchObject({
      relay: { action: "reboot", fields: {} },
    });
    expect(routed("POST", "/api/machines/edge-7/updates")).toMatchObject({
      relay: { action: "updates", fields: {} },
    });
    expect(
      routed("GET", "/api/machines/edge-7/journal?unit=nginx.service&lines=100")
    ).toMatchObject({
      relay: {
        action: "journal",
        fields: { unit: "nginx.service", lines: "100" },
      },
    });
  });

  test("refuses each of the four ops, with 401 and nothing signed, to a caller who is not signed in", () => {
    const asks = [
      ["POST", "/api/machines/edge-7/restart-unit", '{"unit":"nginx.service"}'],
      ["POST", "/api/machines/edge-7/reboot", ""],
      ["POST", "/api/machines/edge-7/updates", ""],
      ["GET", "/api/machines/edge-7/journal?unit=nginx.service&lines=10", ""],
    ] as const;

    for (const [caller, error] of [
      [SIGNED_OUT, "Sign in with GitHub."],
      [NOT_SET_UP, "GitHub sign-in is not set up on this hub."],
    ] as const) {
      for (const [method, url, body] of asks) {
        expect(
          replied(route(request(method, url, caller, body), hubWith()))
        ).toEqual({ status: 401, body: { error } });
      }
    }
  });

  test("refuses a bad unit, devboxd's own, or too many lines with 400 before it signs anything", () => {
    const restart = (unit: string) =>
      replied(
        routed(
          "POST",
          "/api/machines/edge-7/restart-unit",
          JSON.stringify({ unit })
        )
      );

    expect(restart("x.service;reboot")).toEqual({
      status: 400,
      body: {
        error:
          "A unit is a name that ends in .service, of letters, digits and @ _ . : -, starting with a letter or digit.",
      },
    });
    expect(restart("-f")).toMatchObject({ status: 400 });
    expect(restart("devbox-updates.service")).toEqual({
      status: 400,
      body: {
        error:
          "Restarting devbox-updates.service would stop the security updates it runs, so a hub cannot ask for it.",
      },
    });
    expect(restart("devboxd.service")).toEqual({
      status: 400,
      body: {
        error:
          "Restarting devboxd.service would cut off devboxd's answer, so a hub cannot ask for it.",
      },
    });
    expect(
      replied(
        routed(
          "POST",
          "/api/machines/edge-7/restart-unit",
          JSON.stringify({ unit: "nginx.service", shell: "reboot" })
        )
      )
    ).toEqual({
      status: 400,
      body: { error: 'Send {"unit": "<name>.service"}.' },
    });
    expect(
      replied(
        routed("GET", "/api/machines/edge-7/journal?unit=a%20b.service&lines=5")
      )
    ).toMatchObject({ status: 400 });
    expect(
      replied(
        routed(
          "GET",
          "/api/machines/edge-7/journal?unit=nginx.service&lines=501"
        )
      )
    ).toEqual({
      status: 400,
      body: { error: "A journal read asks for 1 to 500 lines." },
    });
    expect(replied(routed("GET", "/api/machines/edge-7/reboot"))).toMatchObject(
      { status: 405 }
    );
  });

  const WORKSPACE_REFUSALS = [
    {
      action: "apply",
      status: 409,
      error:
        "this machine names no workspace user, and devboxd does not do that itself",
      page: "devboxd on edge-7 does not know whose devbox to ask for that, so nothing was done. Root on edge-7 names that user, and docs/daemon.md says how.",
    },
    {
      action: "update",
      status: 403,
      error:
        "this machine allows a hub only the workspace's log and board reads",
      page: "edge-7 lets this hub read its workspace's log and board, and ask nothing else of it, so nothing was done. Root on edge-7 can allow the rest, and docs/daemon.md says how.",
    },
    {
      action: "board",
      status: 409,
      error: "the workspace agent is not connected",
      page: "The part of devbox that runs as your user on edge-7 is not connected, so nothing was done. Run devbox up there as that user to start it.",
    },
    {
      action: "install",
      status: 504,
      error:
        "the workspace agent did not answer in time, and it may have acted on the request",
      page: "edge-7's workspace agent did not answer in time, and it may have acted on the request. Activity on its page shows whether a run started.",
    },
    {
      action: "apply",
      status: 502,
      error:
        "the workspace agent disconnected before it answered, and it may have acted on the request",
      page: "edge-7's workspace agent disconnected before it answered, and it may have acted on the request. Activity on its page shows whether a run started.",
    },
    {
      action: "log",
      status: 502,
      error: "the workspace agent's answer is longer than a frame to the hub",
      page: "The answer from edge-7 was too long to show. What you asked for may have run: Activity on its page shows whether it did.",
    },
    {
      action: "pair",
      status: 502,
      error: "the workspace agent answered with a status outside 100 to 599",
      page: "edge-7 gave an answer this hub cannot read. What you asked for may have run: Activity on its page shows whether it did. Update devbox there if this goes on.",
    },
    {
      action: "leave",
      status: 500,
      error:
        "devboxd could not drop that key from its settings, so it still trusts it",
      page: "edge-7 could not drop this hub's key from devboxd's settings, so it still trusts this hub and stays on the page.",
    },
  ] as const;

  for (const r of WORKSPACE_REFUSALS) {
    test(`tells the page devboxd's ${r.status} for ${r.action} in the hub's own words: ${r.error}`, () => {
      expect(pageGets(r.action, r.status, r.error)).toEqual({
        status: r.status,
        error: r.page,
      });
    });
  }

  test("tells the page each refusal devboxd gives, in its own words and with its status", () => {
    expect(
      pageGets("reboot", 403, "this machine does not allow reboot")
    ).toEqual({
      status: 403,
      error:
        "edge-7 does not allow rebooting, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.",
    });
    expect(pageGets("journal", 404, "devboxd does not do journal")).toEqual({
      status: 404,
      error:
        "The devboxd on edge-7 is too old for showing a journal, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.",
    });
    expect(pageGets("update", 404, "devboxd does not do update")).toEqual({
      status: 404,
      error:
        "The devboxd on edge-7 is too old for updating itself, so nothing was done. Root on edge-7 updates it with the install command, which docs/daemon.md has in full. Then try again.",
    });
    expect(
      pageGets(
        "restart-unit",
        400,
        "a unit is a name that ends in .service, of letters, digits and @ _ . : -, starting with a letter or digit"
      )
    ).toMatchObject({ status: 400 });
    expect(
      pageGets(
        "restart-unit",
        400,
        "restarting devboxd.service would cut off devboxd's answer, so a hub cannot ask for it"
      )
    ).toMatchObject({ status: 400 });
    expect(
      pageGets(
        "restart-unit",
        409,
        "devboxd does not see rc-local.service running a process or failed, and it restarts only a service that runs one or that failed"
      )
    ).toEqual({
      status: 409,
      error:
        "devboxd on edge-7 does not see that unit running a process or failed, and it restarts only a service that runs one or that failed. To run it again, restart it on edge-7 yourself.",
    });
    expect(
      pageGets(
        "restart-unit",
        409,
        "systemd-tmpfiles-setup.service is a one-off job, Type=oneshot, and a hub restarts services and runs no one-off jobs"
      )
    ).toEqual({
      status: 409,
      error:
        "edge-7 runs that unit as a one-off job, and a hub restarts services and runs no one-off jobs. If it should run again, run it on edge-7 yourself.",
    });
    expect(
      pageGets(
        "restart-unit",
        504,
        "systemctl did not finish the restart in time, and systemd may still be working on it"
      )
    ).toEqual({
      status: 504,
      error:
        "edge-7 did not finish restarting the unit in time, and systemd there may still be working on it. Read its journal before you try again.",
    });
    expect(
      pageGets("journal", 400, "a journal read asks for 1 to 500 lines")
    ).toEqual({
      status: 400,
      error: "A journal read asks for 1 to 500 lines.",
    });
    expect(
      pageGets(
        "restart-unit",
        500,
        "devboxd could not write its action log, so it ran nothing"
      )
    ).toEqual({
      status: 500,
      error: "edge-7 could not write its action log, so it ran nothing.",
    });
    expect(pageGets("deploy", 503, BUSY)).toEqual({
      status: 503,
      error:
        "edge-7 is busy with as many requests as it takes at once, so it did nothing. Try again in a moment.",
    });
    expect(pageGets("project-secret", 429, ASKED_TOO_OFTEN)).toEqual({
      status: 429,
      error:
        "edge-7 was asked for more in a minute than it takes, so it did nothing. Try again in a minute.",
    });
    expect(
      pageGets("updates", 409, "security updates already run on this machine")
    ).toEqual({
      status: 409,
      error:
        "edge-7 is already installing security updates. The journal of devbox-updates.service on it shows how they go.",
    });
    expect(
      pageGets(
        "updates",
        409,
        "unattended-upgrade is not installed, so devboxd installs no security updates here"
      )
    ).toEqual({
      status: 409,
      error:
        "edge-7 has no unattended-upgrade. Install the unattended-upgrades package there, then try again.",
    });
    expect(
      pageGets(
        "updates",
        409,
        "this machine has neither apt nor dnf, so devboxd installs no security updates here"
      )
    ).toEqual({
      status: 409,
      error:
        "edge-7 has neither apt nor dnf, so devboxd installs no security updates there.",
    });
    expect(
      pageGets("journal", 403, "this spoke does not trust that key")
    ).toEqual({
      status: 403,
      error:
        "edge-7 does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it.",
    });
    expect(
      pageGets("restart-unit", 401, "the request is too old or too new")
    ).toEqual({
      status: 502,
      error:
        "edge-7 did not take this hub's signature. Check that its clock is right, then try again.",
    });
  });

  test("tells the page a spoke, which takes no op, needs devboxd", () => {
    expect(
      pageGets("restart-unit", 400, "this spoke does not do that")
    ).toEqual({
      status: 409,
      error:
        "edge-7 does not run devboxd, which a hub needs for restarting a service, so nothing was done. docs/daemon.md says how to install it.",
    });
  });

  test("passes devboxd's answer on, and its words for a failure stay its own", () => {
    const ok200 = spokeReply(
      "restart-unit",
      "edge-7",
      Option.some({
        status: 200,
        body: JSON.stringify({ restarted: "nginx.service" }),
      })
    );

    const failed = spokeReply(
      "restart-unit",
      "edge-7",
      refusing(502, "systemctl could not restart that unit")
    );

    expect([
      ok200.status,
      readJson(Schema.Unknown, String(ok200.body)),
    ]).toEqual([200, { restarted: "nginx.service" }]);
    expect([
      failed.status,
      readJson(Schema.Unknown, String(failed.body)),
    ]).toEqual([502, { error: "edge-7 did not restart the unit." }]);
  });
});

const lineTo = (m: FakeMachine, answer: Answer, calls: Calls) => {
  const line: Line = {
    send: (text) => {
      const down = Schema.decodeUnknownSync(Down)(text);

      void (async () => {
        const { value } = await runWith(m, answer(down));
        calls.answer(line, value);
      })();
    },
  };

  return line;
};

const relayed = async (
  m: FakeMachine,
  answer: Answer,
  action: "restart-unit" | "reboot",
  fields: Fields
) => {
  const calls = new Calls();
  const line = lineTo(m, answer, calls);

  return await relay(
    calls,
    () => [line],
    { action, fields, name: "edge-7", signer: SIGNER },
    Date.now
  );
};

describe("the Worker hub relaying an op to devboxd", () => {
  test("signs a restart devboxd runs, and the page gets its answer", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    running(m, "nginx.service");
    const answer = daemonOn(m, ["restart-unit"]);

    const reply = await relayed(m, answer, "restart-unit", {
      unit: "nginx.service",
    });

    expect([
      reply.status,
      readJson(Schema.Unknown, String(reply.body)),
    ]).toEqual([200, { restarted: "nginx.service" }]);
    expect(changesOf(m)).toEqual([
      ["systemctl", "try-restart", "--", "nginx.service"],
    ]);
  });

  test("an op the machine does not allow: the page gets 403, and nothing runs", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    const answer = daemonOn(m, ["restart-unit"]);

    const reply = await relayed(m, answer, "reboot", {});

    expect([
      reply.status,
      readJson(Schema.Unknown, String(reply.body)),
    ]).toEqual([
      403,
      {
        error:
          "edge-7 does not allow rebooting, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.",
      },
    ]);
    expect(m.calls).toEqual([]);
  });
});
