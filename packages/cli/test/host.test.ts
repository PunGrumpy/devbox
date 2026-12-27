import { beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  Host,
  KILL_AFTER_MS,
  procsOf,
  runtimeDirOf,
  TIMED_OUT,
} from "@devbox/machine/host.ts";
import { bootedAtOfStat } from "@devbox/machine/vitals.ts";
import { Effect, Option, Schema } from "effect";

import { poll } from "./support/run.ts";

const answers = async (port: number, address: string) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      const host = yield* Host;

      return yield* host.answers(port, address);
    }).pipe(Effect.provide(Host.layer))
  );

const listen = (hostname: string) => {
  try {
    return Bun.serve({ hostname, port: 0, fetch: () => new Response("ok") });
  } catch {
    return null;
  }
};

const program = (dir: string, name: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name), "#!/bin/sh\n", { mode: 0o755 });
};

const whichOn = async (
  searchPath: string,
  name: string,
  options?: { readonly outside?: string }
) => {
  const saved = process.env.PATH;
  process.env.PATH = searchPath;

  try {
    return await Effect.runPromise(
      Effect.gen(function* () {
        const host = yield* Host;

        return yield* host.which(name, options);
      }).pipe(Effect.provide(Host.layer))
    );
  } finally {
    process.env.PATH = saved;
  }
};

const ranOnHost = async (
  argv: readonly string[],
  options: { readonly limitBytes?: number; readonly timeoutMs?: number }
) => {
  const started = performance.now();

  const ran = await Effect.runPromise(
    Effect.gen(function* () {
      const host = yield* Host;

      return yield* host.run(argv, options);
    }).pipe(Effect.provide(Host.layer))
  );

  return { ...ran, tookMs: performance.now() - started };
};

const isAlive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const host = async <A>(use: (h: Host["Service"]) => Effect.Effect<A>) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      return yield* use(yield* Host);
    }).pipe(Effect.provide(Host.layer))
  );

const disk = async (mount: string, fs?: string) =>
  await host((h) => h.diskOf(mount, fs));

describe("Host.run", () => {
  let stubborn: Awaited<ReturnType<typeof ranOnHost>>;
  let isLeft = true;

  beforeAll(async () => {
    stubborn = await ranOnHost(
      ["/bin/sh", "-c", "trap '' TERM; echo $$; exec sleep 30"],
      { timeoutMs: 100 }
    );
    isLeft = isAlive(Number(stubborn.stdout));
  }, 60_000);

  test("stops reading at limitBytes a command that prints without end, kills it, and returns", async () => {
    const limit = 64 * 1024;
    const ran = await ranOnHost(["yes"], { limitBytes: limit });

    expect(ran.stdout).toHaveLength(limit);
    expect(ran.stdout).toBe("y\n".repeat(limit / 2));
    expect(ran.code).not.toBe(0);
  });

  test("returns soon after the command exits, though a process it left behind holds its output open", async () => {
    const ran = await ranOnHost(["/bin/sh", "-c", "sleep 4 & echo started"], {
      timeoutMs: 10_000,
    });

    expect(ran.stdout).toBe("started\n");
    expect(ran.code).toBe(0);
    expect(ran.tookMs).toBeLessThan(3000);
  });

  test("says a command ran out of time, also when it exits with 0 once it is stopped", async () => {
    const ran = await ranOnHost(
      ["/bin/sh", "-c", "trap 'exit 0' TERM; sleep 10 & wait"],
      { timeoutMs: 300 }
    );

    expect(ran.code).toBe(TIMED_OUT);
    expect(ran.tookMs).toBeLessThan(3000);
  });

  test("kills a command that is past its time and does not stop when asked", () => {
    expect(stubborn.code).toBe(TIMED_OUT);
    expect(isLeft).toBe(false);
    expect(stubborn.tookMs).toBeGreaterThan(KILL_AFTER_MS);
    expect(stubborn.tookMs).toBeLessThan(KILL_AFTER_MS + 4000);
  });
});

describe("Host.diskOf", () => {
  test.if(existsSync("/proc/mounts"))(
    "gives a share's bytes from a stat of its own, as it gives a local disk's, where /proc/mounts names its type",
    async () => {
      const [local, share] = await Promise.all([
        disk("/", "ext4"),
        disk("/", "nfs4"),
      ]);

      const { total, used } = Option.getOrThrow(local);
      expect(Option.getOrThrow(share).total).toBe(total);
      expect(Math.abs(Option.getOrThrow(share).used - used)).toBeLessThan(
        total / 100
      );
    }
  );

  test("asks a program of its own for a share alone, so a hung one holds up no local disk", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "devbox-stat-"));
    const saved = process.env.PATH;

    writeFileSync(path.join(dir, "stat"), "#!/bin/sh\necho 100 40 4096\n", {
      mode: 0o755,
    });
    process.env.PATH = dir;

    try {
      const [local, share] = await Promise.all([
        disk("/", "ext4"),
        disk("/", "nfs4"),
      ]);

      expect(share).toEqual(Option.some({ total: 409_600, used: 245_760 }));
      expect(local).not.toEqual(share);
    } finally {
      process.env.PATH = saved;
    }
  });

  test("gives none for a mount that is not there, whatever its name holds", async () => {
    expect(
      await Promise.all([
        disk("/made-up\nmount", "ext4"),
        disk("/made-up\nmount", "nfs4"),
        disk("--help", "nfs4"),
      ])
    ).toEqual([Option.none(), Option.none(), Option.none()]);
  });
});

describe("Host.which", () => {
  test("with outside, a program only under that directory is not found, even through a link", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "devbox-which-"));
    const mise = path.join(dir, "mise");
    const shims = path.join(mise, "shims");
    const system = path.join(dir, "usr-bin");
    program(shims, "made-up-npm");
    symlinkSync(mise, path.join(dir, "linked-mise"));
    const linked = path.join(dir, "linked-mise", "shims");

    expect(await whichOn(shims, "made-up-npm")).toBe(true);
    expect(await whichOn(shims, "made-up-npm", { outside: mise })).toBe(false);
    expect(await whichOn(linked, "made-up-npm", { outside: mise })).toBe(false);

    program(system, "made-up-npm");
    expect(
      await whichOn(`${shims}:${system}`, "made-up-npm", { outside: mise })
    ).toBe(true);
  });
});

describe("Host.answers", () => {
  test("probes the address it is given, not loopback", async () => {
    const server = listen("127.0.0.1");

    if (server === null || server.port === undefined) {
      throw new Error("expected server listening on 127.0.0.1");
    }

    const { port } = server;

    try {
      expect(await answers(port, "127.0.0.1")).toBe(true);
      expect(await answers(port, "127.0.0.2")).toBe(false);
    } finally {
      await server.stop(true);
    }
  });

  test("puts an IPv6 address in brackets", async () => {
    const server = listen("::1");

    if (server === null) {
      return;
    }

    const { port } = server;

    if (port === undefined) {
      throw new Error("expected listening port on ::1");
    }

    try {
      expect(await answers(port, "::1")).toBe(true);
    } finally {
      await server.stop(true);
    }
  });
});

const none = () => false;
const all = () => true;

describe("runtimeDirOf", () => {
  test("is XDG_RUNTIME_DIR when the process has it, else /run/user/<uid> when that exists, else none", () => {
    expect(runtimeDirOf("/run/user/1001", 1000, none)).toEqual(
      Option.some("/run/user/1001")
    );
    expect(runtimeDirOf(undefined, 1000, all)).toEqual(
      Option.some("/run/user/1000")
    );
    expect(runtimeDirOf("", 1000, all)).toEqual(Option.some("/run/user/1000"));
    expect(runtimeDirOf(undefined, 1000, none)).toEqual(Option.none());
  });
});

describe("Host.vitals", () => {
  test("reads this machine", async () => {
    const v = await host((h) => h.vitals("/"));
    expect(v.load).toBeGreaterThanOrEqual(0);
    expect(v.memory.used).toBeLessThanOrEqual(v.memory.total);
    expect(v.memory.total).toBeGreaterThan(0);
    expect(v.disk.used).toBeLessThanOrEqual(v.disk.total);
    expect(v.disk.total).toBeGreaterThan(0);
  });

  test.if(existsSync("/proc/stat"))(
    "says when this Linux machine booted, as /proc/stat does, and in the past",
    async () => {
      const v = await host((h) => h.vitals("/"));
      const booted = bootedAtOfStat(readFileSync("/proc/stat", "utf-8"));

      expect(booted).not.toBeNull();
      expect(v.bootedAt).toBe(booted);
      expect(Date.parse(v.bootedAt ?? "")).toBeLessThan(Date.now());
    }
  );

  test("measures no CPU or network on its first reading, nor on one a moment later", async () => {
    const [first, second] = await host((h) =>
      Effect.gen(function* () {
        const before = yield* h.vitals("/");

        return [before, yield* h.vitals("/")] as const;
      })
    );

    expect([first.cpu, first.network]).toEqual([null, null]);
    expect([second.cpu, second.network]).toEqual([null, null]);
    expect(second.memory.total).toBeGreaterThan(0);
  });
});

const Exited = Schema.fromJsonString(
  Schema.Struct({ code: Schema.Int, endedAt: Schema.String })
);

const ended = async (exit: string) =>
  (await poll(
    () => (existsSync(exit) ? readFileSync(exit, "utf-8") : undefined),
    250,
    20
  )) ?? "";

describe("Host.spawnDetached with an exit record", () => {
  test("logs what the command prints, then writes its exit code and when it ended", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "devbox-run-"));
    const log = path.join(dir, "run.log");
    const exit = path.join(dir, "run.exit");

    await host((h) =>
      h.spawnDetached(["/bin/sh", "-c", "echo setting up; exit 3"], {
        env: {},
        log,
        exit,
      })
    );

    const record = Schema.decodeUnknownSync(Exited)(await ended(exit));

    expect(record.code).toBe(3);
    expect(Date.parse(record.endedAt)).not.toBeNaN();
    expect(readFileSync(log, "utf-8")).toBe("setting up\n");
  });

  test("while the command runs, its process names the exit record and none is written yet", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "devbox-run-"));
    const exit = path.join(dir, "run.exit");

    const pid = await host((h) =>
      h.spawnDetached(["sleep", "5"], {
        env: {},
        log: path.join(dir, "log"),
        exit,
      })
    );

    try {
      const listed = await host((h) => h.processes);

      expect(listed.some((p) => p.pid === pid && p.argv.includes(exit))).toBe(
        true
      );
      expect(existsSync(exit)).toBe(false);
    } finally {
      await host((h) => h.stop(pid));
    }
  });

  test("records 0 for a command that succeeds", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "devbox-run-"));
    const exit = path.join(dir, "run.exit");

    await host((h) =>
      h.spawnDetached(["true"], { env: {}, log: path.join(dir, "log"), exit })
    );

    expect(Schema.decodeUnknownSync(Exited)(await ended(exit)).code).toBe(0);
  });
});

describe("processes where there is no /proc", () => {
  test("reads each pid and command line that ps lists, and skips its blank lines", () => {
    expect(
      procsOf(
        "    1 /sbin/launchd\n  812 /bin/sh -c run devbox-run /Users/a b/runs/x.exit\n\n"
      )
    ).toEqual([
      { pid: 1, argv: ["/sbin/launchd"] },
      {
        pid: 812,
        argv: [
          "/bin/sh",
          "-c",
          "run",
          "devbox-run",
          "/Users/a",
          "b/runs/x.exit",
        ],
      },
    ]);
  });
});
