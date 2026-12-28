import { describe, expect, test } from "bun:test";

import {
  doctorHere,
  failedIn,
  FIRST_LOOK_MS,
  LOOK_EVERY_MS,
  LOOK_MS,
  MOST_DETAIL_CHARS,
  MOST_DETAILS,
} from "@devbox/daemon/doctor.ts";
import { halfHere, reportHere } from "@devbox/daemon/report.ts";
import { Report } from "@devbox/machine/fleet.ts";
import type { Doctor } from "@devbox/machine/vitals.ts";
import { keepable, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { bytesOf, MAX_AGENT_LINE_BYTES } from "@devbox/machine/workspace.ts";
import { Clock, Effect, Option, Schema } from "effect";

import { clockAt } from "./support/clock.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith, waitFor } from "./support/run.ts";
import { answerOf } from "./support/spoke.ts";

const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const MINUTE = 60_000;

const UBUNTU = 'ID=ubuntu\nNAME="Ubuntu"\nVERSION_ID="26.04"\n';
const RECORD = `${JSON.stringify({ kind: "install", version: "0.0.5" })}\n`;
const OS = { id: "ubuntu", name: "Ubuntu", version: "26.04", t3os: "0.0.5" };

const printed = (
  checks: Readonly<Record<string, { status: string; detail: string }>>
) => JSON.stringify([{ host: "PC-1", checks }]);

const withT3os = (stdout: string) => {
  const m = makeMachine();
  writeRoot(m, "etc/os-release", UBUNTU);
  writeRoot(m, "var/lib/t3os/history.jsonl", RECORD);
  m.respond = (argv) =>
    argv[0] === "t3os" ? { stdout, code: 1, stderr: "" } : undefined;

  return m;
};

const looksOf = (m: FakeMachine) =>
  m.runs.filter(({ argv }) => argv[0] === "t3os");

const watching = async <A>(
  m: FakeMachine,
  look: (
    doctor: () => Option.Option<Doctor>,
    after: (ms: number) => Effect.Effect<void>
  ) => Effect.Effect<A>
) => {
  const time = clockAt(NOW);

  const after = (ms: number) =>
    Effect.promise(async () => {
      await time.pass(ms);
    });

  const { value } = await runWith(
    m,
    Effect.scoped(
      Effect.flatMap(doctorHere, (doctor) =>
        Effect.andThen(
          Effect.promise(async () => {
            await time.asleepFor(FIRST_LOOK_MS);
          }),
          look(doctor, after)
        )
      )
    ).pipe(Effect.provideService(Clock.Clock, time.clock))
  );

  return value;
};

const PASSED = { "boot.clock": { status: "ok", detail: "in sync" } };

const TWO_FAILED = {
  ...PASSED,
  "limits.swap": { status: "WARN", detail: "no swap" },
  "jobs.runner": { status: "-", detail: "no runner here" },
  "sandbox.firewall": { status: "FAIL", detail: "not loaded" },
};

describe("what t3os doctor printed", () => {
  test("names each check that did not pass once, the failed ones first, and no other", () => {
    const statuses = ["ok", "WARN", "FAIL", "-"] as const;

    for (let seed = 0; seed < 500; seed += 1) {
      const checks = Object.fromEntries(
        Array.from({ length: 1 + (seed % 40) }, (_, at) => {
          const status = statuses[(seed * 7 + at * at + (at % 3)) % 4] ?? "ok";

          return [`part.${at}`, { status, detail: "x".repeat(seed) }];
        })
      );

      const failed = Option.getOrThrow(failedIn(printed(checks)));

      const wrong = Object.entries(checks).filter(
        ([, { status }]) => status === "FAIL" || status === "WARN"
      );

      expect(failed.map(({ check }) => check).toSorted()).toEqual(
        wrong.map(([check]) => check).toSorted()
      );
      expect(failed.map(({ status }) => status)).toEqual(
        failed.map(({ status }) => status).toSorted()
      );
      expect(
        failed.every(({ detail }) => detail.length <= MOST_DETAIL_CHARS)
      ).toBe(true);
      expect(
        failed.filter(({ detail }) => detail !== "").length
      ).toBeLessThanOrEqual(MOST_DETAILS);
    }
  });

  test("is no answer where it names no check, as when the doctor ran out of time, or is not its JSON", () => {
    const answers = [
      printed({}),
      JSON.stringify([{ host: "PC-1", checks: {}, error: "timed out" }]),
      "",
      "t3os: command not found",
      "[]",
      "{}",
      printed(TWO_FAILED).slice(0, -1),
    ];

    expect(answers.map((text) => Option.isNone(failedIn(text)))).toEqual(
      answers.map(() => true)
    );
  });
});

describe("a look at t3os doctor", () => {
  test("comes two minutes after the start and once an hour from then, however often a report asks", async () => {
    const m = withT3os(printed(TWO_FAILED));

    const found = await watching(m, (doctor, after) =>
      Effect.gen(function* () {
        const before = doctor();
        yield* after(FIRST_LOOK_MS);
        const first = doctor();

        for (let asked = 0; asked < 59; asked += 1) {
          yield* after(MINUTE);
          doctor();
        }

        const looks = looksOf(m).length;
        yield* after(MINUTE);

        return { before, first, looks, last: doctor() };
      })
    );

    expect(found.before).toEqual(Option.none());
    expect(found.first).toEqual(
      Option.some({
        checkedAt: "2026-12-10T12:02:00.000Z",
        failed: [
          { check: "sandbox.firewall", status: "FAIL", detail: "not loaded" },
          { check: "limits.swap", status: "WARN", detail: "no swap" },
        ],
      })
    );
    expect(found.looks).toBe(1);
    expect(Option.getOrThrow(found.last).checkedAt).toBe(
      "2026-12-10T13:02:00.000Z"
    );
    expect(looksOf(m)).toHaveLength(2);
  });

  test("asks for the names to be masked, and gives up after its time limit", async () => {
    const m = withT3os(printed(PASSED));

    await watching(m, (_, after) => after(FIRST_LOOK_MS));

    expect(
      looksOf(m).map(({ argv, timeoutMs }) => ({ argv, timeoutMs }))
    ).toEqual([{ argv: ["t3os", "doctor", "--share"], timeoutMs: LOOK_MS }]);
  });

  test("never happens on a machine without t3os", async () => {
    const m = withT3os(printed(TWO_FAILED));
    writeRoot(m, "var/lib/t3os/history.jsonl", "");

    const found = await watching(m, (doctor, after) =>
      Effect.gen(function* () {
        yield* after(FIRST_LOOK_MS);
        yield* after(LOOK_EVERY_MS);

        return doctor();
      })
    );

    expect(found).toEqual(Option.none());
    expect(looksOf(m)).toEqual([]);
  });

  test("that got no answer leaves what the one before found, with its time", async () => {
    const m = withT3os(printed(TWO_FAILED));

    const [first, second] = await watching(m, (doctor, after) =>
      Effect.gen(function* () {
        yield* after(FIRST_LOOK_MS);
        const before = doctor();
        m.respond = () => ({ code: 124, stdout: "", stderr: "" });
        yield* after(LOOK_EVERY_MS);

        return [before, doctor()] as const;
      })
    );

    expect(looksOf(m)).toHaveLength(2);
    expect(Option.isSome(first)).toBe(true);
    expect(second).toEqual(first);
  });

  test("that never ends holds up nobody who asks what was found", async () => {
    const m = withT3os("");
    m.respondLater = (argv) => (argv[0] === "t3os" ? Effect.never : undefined);
    const time = clockAt(NOW);

    const { value: found } = await runWith(
      m,
      Effect.scoped(
        Effect.gen(function* () {
          const doctor = yield* doctorHere;

          yield* Effect.promise(async () => {
            await time.asleepFor(FIRST_LOOK_MS);
          });

          time.skip(FIRST_LOOK_MS);
          yield* waitFor(() => looksOf(m).at(0));

          return doctor();
        })
      ).pipe(Effect.provideService(Clock.Clock, time.clock))
    );

    expect(found).toEqual(Option.none());
  });
});

const optionsOn = (m: FakeMachine, doctor: Option.Option<Doctor>) => ({
  devbox: { version: "0.1.0", commit: null },
  doctor: () => doctor,
  home: m.home,
  t3: Option.none(),
  t3Host: "127.0.0.1",
  t3Port: 3773,
});

const saidBy = async (m: FakeMachine, doctor: Option.Option<Doctor>) => {
  const options = optionsOn(m, doctor);

  const { value: report } = await runWith(
    m,
    reportHere({ ...options, kind: "vm", trusts: () => [] }, null)
  );

  const { value: half } = await runWith(m, halfHere(options));
  const line = Option.getOrThrow(half);

  expect(bytesOf(line)).toBeLessThanOrEqual(MAX_AGENT_LINE_BYTES);

  return {
    keepable: keepable(report),
    report: Schema.decodeUnknownSync(Report)(report),
    half: Schema.decodeUnknownSync(WorkspaceFrame)(line).workspace,
  };
};

const foundIn = (checks: number, chars: number) =>
  ({
    checkedAt: "2026-12-10T12:00:00.000Z",
    failed: Array.from({ length: checks }, (_, at) => ({
      check: `part.${at}`,
      status: "FAIL",
      detail: "é".repeat(chars),
    })),
  }) satisfies Doctor;

const deviceOf = (name: string, at: number) => ({
  HostName: name,
  DNSName: `${name}.tail1234.ts.net.`,
  TailscaleIPs: [`100.64.${Math.floor(at / 250)}.${1 + (at % 250)}`],
  OS: "linux",
  Online: true,
});

const tailnetOf = (peers: number) =>
  JSON.stringify({
    Self: deviceOf("edge-7", 0),
    Peer: Object.fromEntries(
      Array.from({ length: peers }, (_, at) => [
        `nodekey:${at}`,
        deviceOf(`box-${at}`, at + 1),
      ])
    ),
  });

describe("what a machine tells the hub of its system", () => {
  test("is the same in a spoke's report, a workspace's half and a spoke's answer", async () => {
    const m = withT3os(printed(TWO_FAILED));
    const { report, half } = await saidBy(m, Option.none());
    const answer = await answerOf(m);

    expect([report.os, half.os, answer.os]).toEqual([OS, OS, OS]);
    expect([report, half, answer].map((said) => "doctor" in said)).toEqual([
      false,
      false,
      false,
    ]);
  });

  test("holds nothing where the machine has no os-release", async () => {
    const { report, half } = await saidBy(makeMachine(), Option.none());

    expect(report).not.toHaveProperty("os");
    expect(half).not.toHaveProperty("os");
  });

  test("has what the doctor found, with every check failed and every detail as long as it can be", async () => {
    const found = foundIn(MOST_DETAILS, MOST_DETAIL_CHARS);
    const said = await saidBy(withT3os(""), Option.some(found));
    const { report, half } = said;

    expect(said.keepable).toBe(true);
    expect(report.doctor).toEqual(found);
    expect(half.doctor).toEqual(found);
  });

  test("leaves out what the doctor found where the report would be too long with it", async () => {
    const said = await saidBy(withT3os(""), Option.some(foundIn(400, 240)));
    const { report, half } = said;

    expect(said.keepable).toBe(true);
    expect(report).not.toHaveProperty("doctor");
    expect(half).not.toHaveProperty("doctor");
    expect([report.os, half.os]).toEqual([OS, OS]);
  });

  test("still has it on a tailnet too large for a report to be short", async () => {
    const m = withT3os("");
    m.binaries.add("tailscale");
    m.respond = (argv) =>
      argv.join(" ") === "tailscale status --json"
        ? { code: 0, stdout: tailnetOf(200), stderr: "" }
        : undefined;

    const found = foundIn(2, 40);
    const said = await saidBy(m, Option.some(found));

    expect(said.report.tailnet?.peers).toHaveLength(200);
    expect(said.keepable).toBe(false);
    expect(said.report.doctor).toEqual(found);
  });
});
