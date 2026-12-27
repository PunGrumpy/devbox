import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDaemon } from "@devbox/daemon/main.ts";
import { Clock, Effect, Fiber } from "effect";

import { makeClocks } from "./search/clocks.ts";
import { makeMachine } from "./support/host.ts";
import { capture, daemonLayer, poll } from "./support/run.ts";

const MINUTES = 60;

const idleHour = async () => {
  const m = makeMachine({ uid: 0, systemd: true });
  const etc = path.join(m.base, "etc", "devbox");
  const state = path.join(m.base, "var", "lib", "devbox");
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

  const settle = async () => {
    const due = 2 * (Math.floor(clocks.steady() / 60_000) + 1);

    await poll(
      () =>
        m.sockets.flatMap(({ sent }) => sent).length >= due ? true : undefined,
      1000,
      1
    );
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

  await settle();
  const before = written();
  m.calls.splice(0);

  await clocks.pass(MINUTES * 60_000, settle);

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
  let hour: Awaited<ReturnType<typeof idleHour>>;

  beforeAll(async () => {
    hour = await idleHour();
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
