import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDaemon } from "@devbox/daemon/main.ts";
import { Clock, Effect, Fiber } from "effect";

import { makeClocks } from "./search/clocks.ts";
import type { FakeMachine } from "./support/host.ts";
import { daemon, serverWith, WEB } from "./support/projects.ts";
import type { Server } from "./support/projects.ts";
import { capture, daemonLayer, poll } from "./support/run.ts";

const MINUTES = 60;

const QUIET_LOOKS = 10;

const STARTING_LOOKS = 100;

const RUNNING_LOOKS = 1000;

const MOST_STARTING_MINUTES = 5;

const untilQuiet: (
  machine: FakeMachine,
  before?: number,
  quiet?: number
) => Promise<void> = async (machine, before = -1, quiet = 0) => {
  if (quiet < QUIET_LOOKS) {
    const { length } = machine.calls;
    await Bun.sleep(1);
    await untilQuiet(machine, length, length === before ? quiet + 1 : 0);
  }
};

const sameWaits = (now: readonly number[], then: readonly number[]) =>
  now.length === then.length && now.every((ms, at) => ms === then[at]);

const idleOn = async ({ m, etc, state }: Server, minutes: number) => {
  m.binaries.add("apt-get");
  m.onDial = (socket) => {
    socket.open();
  };

  for (const dir of [etc, state]) {
    mkdirSync(dir, { recursive: true });
  }

  writeFileSync(
    path.join(etc, "daemon.json"),
    JSON.stringify({
      hubUrl: "https://hub.example.com",
      trust: [],
      workspace: null,
      ops: [],
    })
  );
  writeFileSync(path.join(state, "hub-join"), "made-up-join-token-0123456789");

  const clocks = makeClocks(Date.parse("2026-12-02T10:00:00.000Z"));
  const frames = () => m.sockets.flatMap(({ sent }) => sent).length;
  let rest: readonly number[] | undefined;
  let restless = 0;

  const settle = async (looks: number) => {
    const before = rest;

    const rests = () =>
      before === undefined ? frames() >= 2 : sameWaits(clocks.waits(), before);

    await poll(() => (rests() ? true : undefined), looks, 1);
    await untilQuiet(m);
    rest = clocks.waits();
    restless += before === undefined || sameWaits(rest, before) ? 0 : 1;
  };

  const started: (left: number) => Promise<void> = async (left) => {
    const before = restless;

    await clocks.pass(60_000, async () => {
      await settle(STARTING_LOOKS);
    });

    if (restless !== before) {
      if (left === 1) {
        throw new Error(
          `the daemon still starts things after ${MOST_STARTING_MINUTES} minutes`
        );
      }

      await started(left - 1);
    }
  };

  const written = () =>
    readdirSync(m.base, { recursive: true, encoding: "utf-8" })
      .map((file) => {
        const { mtimeMs, size } = statSync(path.join(m.base, file));

        return `${file} ${size} ${mtimeMs}`;
      })
      .toSorted();

  const fiber = Effect.runFork(
    runDaemon(["run", "--etc", etc, "--state", state]).pipe(
      Effect.provide(daemonLayer(m, capture().output)),
      Effect.provideService(Clock.Clock, clocks.clock)
    )
  );

  await settle(STARTING_LOOKS);
  await started(MOST_STARTING_MINUTES);

  const before = written();
  m.calls.splice(0);
  restless = 0;

  await clocks.pass(minutes * 60_000, async () => {
    await settle(RUNNING_LOOKS);
  });

  if (restless > 0) {
    throw new Error(
      `${restless} times the daemon came to rest with other waits than before, so its ${minutes} minutes cannot be counted`
    );
  }

  const calls = new Map<string, number>();

  for (const [command = ""] of m.calls) {
    calls.set(command, (calls.get(command) ?? 0) + 1);
  }

  await Effect.runPromise(Fiber.interrupt(fiber));

  return {
    before,
    after: written(),
    sockets: m.sockets.length,
    calls: Object.fromEntries(calls),
  };
};

describe("an hour with nothing to do", () => {
  let hour: Awaited<ReturnType<typeof idleOn>>;

  beforeAll(async () => {
    hour = await idleOn(serverWith(), MINUTES);
  }, 60_000);

  test("costs one systemctl and one ss a minute, and one look for updates, over one socket", () => {
    expect(hour).toMatchObject({
      sockets: 1,
      calls: { systemctl: MINUTES, ss: MINUTES, "apt-get": 1 },
    });
    expect(Object.keys(hour.calls)).toHaveLength(3);
  });

  test("writes nothing to the disk", () => {
    expect(hour.after).toEqual(hour.before);
  });
});

const idleWith = async (projects: number) => {
  const server = serverWith();

  await daemon(server, (hub) =>
    Effect.forEach(Array.from({ length: projects }).keys(), (i) => {
      const name = `web-${i}`;

      return Effect.andThen(
        hub.settle({ ...WEB, name, domains: [`${name}.example.com`] }),
        hub.settled(name, 0)
      );
    })
  );

  const { calls } = await idleOn(server, 10);

  return calls.docker ?? 0;
};

describe("ten minutes with projects that all run", () => {
  let one = 0;
  let twenty = 0;

  beforeAll(async () => {
    one = await idleWith(1);
    twenty = await idleWith(20);
  }, 60_000);

  test("ask docker about them all at once, and not about each", () => {
    expect(one).toBeGreaterThan(0);
    expect(twenty).toBeLessThanOrEqual(2 * one);
  });
});
