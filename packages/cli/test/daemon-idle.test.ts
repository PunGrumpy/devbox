import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDaemon } from "@devbox/daemon/main.ts";
import { Clock, Effect, Fiber } from "effect";

import { makeClocks } from "./search/clocks.ts";
import { makeMachine } from "./support/host.ts";
import { capture, daemonLayer, poll } from "./support/run.ts";

const MINUTES = 60;

test("an hour with nothing to do costs one systemctl and one ss a minute, one look for updates, and no write to the disk", async () => {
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

  /** Waits until the report and the inventory of each minute so far are out. */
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

  for (let minute = 0; minute < MINUTES; minute += 1) {
    await clocks.pass(60_000, settle);
  }

  const calls = new Map<string, number>();

  for (const [command = ""] of m.calls) {
    calls.set(command, (calls.get(command) ?? 0) + 1);
  }

  await Effect.runPromise(Fiber.interrupt(fiber));

  expect(m.sockets).toHaveLength(1);
  expect(Object.fromEntries(calls)).toEqual({
    systemctl: MINUTES,
    ss: MINUTES,
    "apt-get": 1,
  });
  expect(written()).toEqual(before);
}, 30_000);
