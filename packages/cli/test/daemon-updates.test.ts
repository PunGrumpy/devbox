import { describe, expect, test } from "bun:test";

import {
  aptPendingOf,
  dnfPendingOf,
  updatesReader,
  UPDATES_EVERY_MS,
} from "@devbox/daemon/host/updates.ts";
import { opOf, RUNS_NOTHING, UPDATES_LOOK_MS } from "@devbox/daemon/ops.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { Clock, Effect, Fiber, Result } from "effect";
import { TestClock } from "effect/testing";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const NOW = Date.parse("2026-12-09T10:00:00.000Z");

const APT = [
  "NOTE: This is only a simulation!",
  "      apt-get needs root privileges for real execution.",
  "      Keep also in mind that locking is deactivated,",
  "      so don't depend on the relevance to the real current situation!",
  "Reading package lists... Done",
  "Building dependency tree... Done",
  "Reading state information... Done",
  "Calculating upgrade... Done",
  "The following packages will be upgraded:",
  "  libssl3t64 openssl tzdata",
  "3 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.",
  "Inst libssl3t64 [3.0.13-0ubuntu3.4] (3.0.13-0ubuntu3.5 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])",
  "Inst openssl [3.0.13-0ubuntu3.4] (3.0.13-0ubuntu3.5 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])",
  "Inst tzdata [2025b-0ubuntu0.24.04] (2025c-0ubuntu0.24.04 Ubuntu:24.04/noble-updates [all])",
  "Conf libssl3t64 (3.0.13-0ubuntu3.5 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])",
  "Conf openssl (3.0.13-0ubuntu3.5 Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64])",
  "Conf tzdata (2025c-0ubuntu0.24.04 Ubuntu:24.04/noble-updates [all])",
  "",
].join("\n");

const DNF_PENDING = [
  "",
  "bash.x86_64                         5.2.26-3.fc40                updates",
  "kernel.x86_64                       6.10.3-200.fc40              updates",
  "openssl-libs.x86_64                 1:3.2.2-3.fc40               updates",
  "Obsoleting Packages",
  "grub2-tools.x86_64                  1:2.06-121.fc40              updates",
  "    grub2-tools.x86_64              1:2.06-120.fc40              @updates",
  "",
].join("\n");

const DNF_SECURITY = [
  "FEDORA-2024-1a2b3c4d5e Important/Sec.  kernel-6.10.3-200.fc40.x86_64",
  "FEDORA-2024-1a2b3c4d5e Important/Sec.  kernel-core-6.10.3-200.fc40.x86_64",
  "FEDORA-2024-9f8e7d6c5b Moderate/Sec.   openssl-libs-1:3.2.2-3.fc40.x86_64",
  "FEDORA-2024-0a0b0c0d0e Low/Sec.        openssl-libs-1:3.2.2-3.fc40.x86_64",
  "",
].join("\n");

const ran = (code: number, stdout = "") =>
  ({ code, stdout, stderr: "" }) satisfies Ran;

const clockAt = (wall: number) => {
  const now = { wall, steady: 0 };
  const nanos = (ms: number) => BigInt(ms) * 1_000_000n;

  const service: Clock.Clock = {
    currentTimeMillisUnsafe: () => now.wall,
    currentTimeMillis: Effect.sync(() => now.wall),
    currentTimeNanosUnsafe: () => nanos(now.wall),
    currentTimeNanos: Effect.sync(() => nanos(now.wall)),
    monotonicTimeNanosUnsafe: () => nanos(now.steady),
    monotonicTimeNanos: Effect.sync(() => nanos(now.steady)),
    sleep: () => Effect.never,
  };

  return Object.assign(now, { service });
};

const reading = async (m: FakeMachine, times: readonly number[]) => {
  const read = updatesReader();

  const { value } = await runWith(
    m,
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW);

      return yield* Effect.forEach(times, (after) =>
        TestClock.adjust(after).pipe(Effect.andThen(read))
      );
    }).pipe(Effect.provide(TestClock.layer()))
  );

  return value;
};

const asked = (m: FakeMachine, command: string) =>
  m.calls.filter((argv) => argv[0] === command).length;

describe("devboxd's pending updates", () => {
  test("on apt are its upgrades, the security ones among them, and whether a reboot is required", async () => {
    const m = makeMachine();
    m.binaries.add("apt-get");
    writeRoot(
      m,
      "var/run/reboot-required",
      "*** System restart required ***\n"
    );
    m.respond = (argv) => (argv[0] === "apt-get" ? ran(0, APT) : undefined);

    const [updates] = await reading(m, [0]);

    expect(updates).toEqual({
      pending: 3,
      security: 2,
      rebootRequired: true,
      checkedAt: "2026-12-09T10:00:00.000Z",
    });
  });

  test("on dnf are its updates, the packages with a security advisory, and whether a reboot is required", async () => {
    const m = makeMachine();
    m.binaries.add("dnf");
    m.respond = (argv) => {
      const said = argv.join(" ");

      if (said === "dnf -q -C check-update") {
        return ran(100, DNF_PENDING);
      }

      if (said === "dnf -q -C updateinfo list --security") {
        return ran(0, DNF_SECURITY);
      }

      return said === "needs-restarting -C -r" ? ran(1) : undefined;
    };

    const [updates] = await reading(m, [0]);

    expect(updates).toEqual({
      pending: 3,
      security: 3,
      rebootRequired: true,
      checkedAt: "2026-12-09T10:00:00.000Z",
    });
  });

  test("on apt count no package as security for its name, and Debian's own as one", () => {
    expect(
      aptPendingOf(
        [
          "Inst libapache2-mod-security2 [2.9.7-1] (2.9.7-2 Ubuntu:24.04/noble-updates [amd64])",
          "Inst made-up-security-tools [1.0] (1.1 Ubuntu:24.04/noble-updates [all]) []",
          "Inst openssl [3.0.13-0] (3.0.13-1 Ubuntu:24.04/noble-security [amd64])",
          "Inst curl [8.14.1-1] (8.14.1-2 Debian-Security:13/stable-security [amd64])",
          "Inst sudo [1.9.13p3-1] (1.9.13p3-2 Debian-Security:12/stable-updates [amd64])",
        ].join("\n")
      )
    ).toEqual({ pending: 5, security: 3 });
  });

  test("on dnf count a package once whose line dnf broke in two", () => {
    expect(
      dnfPendingOf(
        [
          "",
          "a-made-up-package-with-a-very-long-name-that-dnf-wraps.noarch",
          "                                    1:2.3-4.fc40             updates",
          "bash.x86_64                         5.2.26-3.fc40            updates",
          "",
        ].join("\n")
      )
    ).toBe(2);
  });

  test.each([
    [
      "a reboot dnf's plugin asks for",
      1,
      "Reboot is required to fully utilize these updates.\n",
      true,
    ],
    ["none the plugin asks for", 0, "", false],
    ["no plugin", 1, "", null],
  ] as const)(
    "on dnf with no needs-restarting, tell %s",
    async (_, code, stdout, needed) => {
      const m = makeMachine();
      m.binaries.add("dnf");
      m.respond = (argv) => {
        const said = argv.join(" ");

        if (said === "dnf -q -C needs-restarting -r") {
          return ran(code, stdout);
        }

        return said.startsWith("needs-restarting") ? ran(127) : ran(0);
      };

      const [updates] = await reading(m, [0]);

      expect(updates?.rebootRequired).toBe(needed);
    }
  );

  test("are asked in English, since what the package manager prints is read", async () => {
    const m = makeMachine();
    m.binaries.add("apt-get");
    const locales: (string | undefined)[] = [];

    m.respond = (argv, env) => {
      if (argv[0] === "apt-get") {
        locales.push(env?.LC_ALL);

        return ran(0, APT);
      }
    };

    await reading(m, [0]);

    expect(locales).toEqual(["C"]);
  });

  test("are asked again within the hour though the machine's clock is set back a year", async () => {
    const m = makeMachine();
    m.binaries.add("apt-get");
    m.respond = (argv) => (argv[0] === "apt-get" ? ran(0, APT) : undefined);
    const clock = clockAt(NOW);
    const read = updatesReader();

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        yield* read;
        clock.wall -= 365 * 24 * UPDATES_EVERY_MS;
        clock.steady += UPDATES_EVERY_MS;

        return yield* read;
      }).pipe(Effect.provideService(Clock.Clock, clock.service))
    );

    expect(asked(m, "apt-get")).toBe(2);
    expect(value?.checkedAt).toBe("2025-12-09T10:00:00.000Z");
  });

  test("on dnf are asked of its cache alone, one command after another, and none after one fails", async () => {
    const m = makeMachine();
    m.binaries.add("dnf");
    m.respond = (argv) =>
      argv.join(" ") === "dnf -q -C check-update"
        ? ran(1, "Error: Cache-only enabled but no cache for 'fedora'")
        : undefined;

    const [updates] = await reading(m, [0]);

    expect(updates).toBeNull();
    expect(m.calls).toEqual([["dnf", "-q", "-C", "check-update"]]);
  });

  test("are asked of the package manager once an hour, and its answer is sent again in between", async () => {
    const m = makeMachine();
    m.binaries.add("apt-get");
    m.respond = (argv) => (argv[0] === "apt-get" ? ran(0, APT) : undefined);

    const answers = await reading(m, [
      0,
      60_000,
      UPDATES_EVERY_MS - 61_000,
      1000,
    ]);

    expect(asked(m, "apt-get")).toBe(2);
    expect(answers.map((u) => u?.checkedAt)).toEqual([
      "2026-12-09T10:00:00.000Z",
      "2026-12-09T10:00:00.000Z",
      "2026-12-09T10:00:00.000Z",
      "2026-12-09T11:00:00.000Z",
    ]);
  });

  test("are asked again at the next read once the security updates a hub asked for end, within the hour", async () => {
    const m = makeMachine({ uid: 0, systemd: true });
    m.binaries.add("apt-get");
    m.binaries.add("unattended-upgrade");
    let simulated = APT;

    m.respond = (argv) => {
      if (argv[0] === "systemd-run") {
        m.units.set("system:devbox-updates.service", {
          active: true,
          enabled: false,
        });

        return ran(0);
      }

      return argv[0] === "apt-get" ? ran(0, simulated) : undefined;
    };

    const read = updatesReader();

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW);
        const before = yield* read;

        const started = Result.getOrThrow(opOf("updates", {}, RUNS_NOTHING));
        const done = yield* started.run;
        const ending = yield* Effect.forkChild(done.after ?? Effect.void);

        yield* TestClock.adjust(UPDATES_LOOK_MS);
        const during = yield* read;

        m.units.set("system:devbox-updates.service", {
          active: false,
          enabled: false,
        });
        simulated = "0 upgraded, 0 newly installed, 0 to remove.\n";
        yield* TestClock.adjust(UPDATES_LOOK_MS);
        yield* Fiber.join(ending);

        const after = yield* read;

        return [before, during, after].map((u) => u?.pending);
      }).pipe(Effect.provide(TestClock.layer()))
    );

    expect(value).toEqual([3, 3, 0]);
    expect(asked(m, "apt-get")).toBe(2);
  });

  test("are null with a package manager devboxd does not know, and with one that fails", async () => {
    const unknown = makeMachine();
    unknown.binaries.add("pacman");

    const failing = makeMachine();
    failing.binaries.add("apt-get");
    failing.respond = (argv) =>
      argv[0] === "apt-get"
        ? ran(100, "E: Could not open lock file")
        : undefined;

    const [[fromUnknown], [fromFailing]] = await Promise.all([
      reading(unknown, [0]),
      reading(failing, [0]),
    ]);

    expect([fromUnknown, fromFailing]).toEqual([null, null]);
  });
});
