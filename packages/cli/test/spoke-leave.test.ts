import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { actionsHere } from "@devbox/daemon/actions.ts";
import { forgetHub } from "@devbox/daemon/leave.ts";
import { Output } from "@devbox/machine/output.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { BunServices } from "@effect/platform-bun";
import {
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
  PlatformError,
} from "effect";

import { cleanReader } from "../src/clean/reader.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { recordFile, recordedUp } from "./support/files.ts";
import { endRun, makeMachine, SELF } from "./support/host.ts";
import { inHubsRun } from "./support/hub-run.ts";
import { capture, devbox, machineLayer, statusOf, up } from "./support/run.ts";
import { KEY, ask, running } from "./support/spoke.ts";

type Machine = ReturnType<typeof makeMachine>;

const OTHER = publicKeyOf(generateKeyPairSync("ed25519").privateKey);
const HUB = "https://hub.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";

const joinFile = (m: Machine) => path.join(m.home, ".config/devbox/hub-join");

const spokeUnit = (m: Machine) =>
  path.join(m.home, ".config/systemd/user/devbox-spoke.service");

const t3Unit = (m: Machine) =>
  path.join(m.home, ".config/systemd/user/t3code.service");

const setUp = async (...flags: readonly string[]) => {
  const m = makeMachine({ userBus: true });
  m.respond = (argv) =>
    argv[0] === "systemd-detect-virt"
      ? { code: 0, stdout: "kvm\n", stderr: "" }
      : undefined;
  const r = await up(m, "--name", "edge-7", "--no-setup", ...flags);
  expect(r.code).toBe(0);

  return m;
};

const recordHubUrl = (m: Machine) => {
  writeFileSync(
    recordFile(m),
    JSON.stringify({
      ...JSON.parse(readFileSync(recordFile(m), "utf-8")),
      up: [...recordedUp(m), "--hub-url", HUB],
    })
  );
  writeFileSync(joinFile(m), `${JOIN_TOKEN}\n`, { mode: 0o600 });
};

const startedUps = (m: Machine) =>
  m.calls
    .filter(
      (argv) => argv[0] === "<detached>" && argv[SELF.length + 1] === "up"
    )
    .map((argv) => argv.slice(SELF.length + 2));

const noRoom = (file: string) =>
  Effect.fail(
    PlatformError.systemError({
      _tag: "Unknown",
      module: "FileSystem",
      method: "writeFileString",
      pathOrDescriptor: file,
      description: "ENOSPC: no space left on device",
    })
  );

const fullDisk = Layer.effect(
  FileSystem.FileSystem,
  Effect.map(FileSystem.FileSystem, (fs) => ({
    ...fs,
    writeFileString: noRoom,
  }))
).pipe(Layer.provideMerge(BunServices.layer));

describe("a hub that asks a spoke to leave", () => {
  test("is no longer trusted, recorded or kept by a spoke unit, and T3 Code stays", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    const before = recordedUp(m);
    const t3 = readFileSync(t3Unit(m), "utf-8");
    const { spoke, base } = await running(m);

    try {
      expect(await statusOf(ask(base, "leave"))).toBe(202);

      const flags = before.filter(
        (arg) => arg !== `--trust=${KEY}` && arg !== "--spoke"
      );

      expect(recordedUp(m)).toEqual(flags);
      expect(startedUps(m)).toEqual([flags]);
      expect(spoke.err()).toContain("a hub asked this machine to leave it");

      endRun(m, 0);
      expect(await statusOf(ask(base, "update"))).toBe(403);

      const done = await inHubsRun(m, async () => await up(m, ...flags));
      expect(done.err).toContain("removed devbox-spoke.service");
      expect(existsSync(spokeUnit(m))).toBe(false);
      expect(readFileSync(t3Unit(m), "utf-8")).toBe(t3);
      expect(recordedUp(m)).toEqual(flags);
    } finally {
      await spoke.stop();
    }
  });

  test("keeps the spoke and every other hub's key", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    const { spoke, base } = await running(m, `--trust=${OTHER}`);

    try {
      expect(await statusOf(ask(base, "leave"))).toBe(202);
      expect(recordedUp(m)).toContain("--spoke");
      expect(recordedUp(m)).toContain(`--trust=${OTHER}`);
      expect(recordedUp(m)).not.toContain(`--trust=${KEY}`);

      const [flags = []] = startedUps(m);
      endRun(m, 0);
      const done = await inHubsRun(m, async () => await up(m, ...flags));
      expect(readFileSync(spokeUnit(m), "utf-8")).toContain(OTHER);
      expect(readFileSync(spokeUnit(m), "utf-8")).not.toContain(KEY);
      expect(done.code).toBe(0);
    } finally {
      await spoke.stop();
    }
  });

  test("stays left when the devbox up of the leave failed and the spoke starts again", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    const first = await running(m, `--trust=${OTHER}`);
    expect(await statusOf(ask(first.base, "leave"))).toBe(202);
    endRun(m, 1);
    await first.spoke.stop();
    expect(readFileSync(spokeUnit(m), "utf-8")).toContain(KEY);

    const { spoke, base } = await running(m, `--trust=${OTHER}`);

    try {
      expect(spoke.err()).toContain("taking requests from 1 hub key");
      expect(await statusOf(ask(base, "update"))).toBe(403);
    } finally {
      await spoke.stop();
    }
  });

  test("keeps its join token when the disk has no room to drop its flags", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    recordHubUrl(m);
    const before = recordedUp(m);

    const forgot = await Effect.runPromise(
      forgetHub(m.home, before, { key: KEY, hubUrl: Option.some(HUB) }).pipe(
        Effect.option,
        Effect.provide(Layer.merge(machineLayer(m), fullDisk))
      )
    );

    expect(Option.isNone(forgot)).toBe(true);
    expect(recordedUp(m)).toEqual(before);
    expect(readFileSync(joinFile(m), "utf-8").trim()).toBe(JOIN_TOKEN);
  });

  test("starts devbox up though the socket it came over drops once the key is forgotten", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    recordHubUrl(m);
    const forgotten = Promise.withResolvers<null>();
    const untrusted: string[] = [];

    const slowDisk = Layer.effect(
      FileSystem.FileSystem,
      Effect.map(FileSystem.FileSystem, (fs) => ({
        ...fs,
        rename: (from: string, to: string) =>
          fs.rename(from, to).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                forgotten.resolve(null);
              })
            ),
            Effect.andThen(Effect.sleep("20 millis"))
          ),
      }))
    ).pipe(Layer.provideMerge(BunServices.layer));

    await Effect.runPromise(
      Effect.gen(function* () {
        const actions = yield* actionsHere({
          cleanReader,
          skillsReader: newSkillsReader(),
          home: m.home,
          who: "spoke",
          untrust: (key) => {
            untrusted.push(key);
          },
        });

        const leave = actions.get("leave");

        if (leave === undefined) {
          return;
        }

        const asked = yield* Effect.forkChild(
          leave({
            key: KEY,
            fields: {},
            hasMore: false,
            via: "socket",
            hubUrl: Option.some(HUB),
          })
        );

        yield* Effect.promise(async () => await forgotten.promise);
        yield* Fiber.interrupt(asked);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(Output, capture().output),
            machineLayer(m),
            slowDisk
          )
        )
      )
    );

    expect(untrusted).toEqual([KEY]);
    expect(startedUps(m)).toEqual([[...recordedUp(m)]]);
    expect(existsSync(joinFile(m))).toBe(false);
  });

  test("says it left when the disk fills once the hub is forgotten, though it cannot run devbox up", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    recordHubUrl(m);
    const untrusted: string[] = [];
    let recordKept = false;

    const fillsUp = Layer.effect(
      FileSystem.FileSystem,
      Effect.map(FileSystem.FileSystem, (fs) => ({
        ...fs,
        rename: (from: string, to: string) =>
          fs.rename(from, to).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                recordKept = true;
              })
            )
          ),
        writeFileString: (file: string, text: string) =>
          recordKept ? noRoom(file) : fs.writeFileString(file, text),
      }))
    ).pipe(Layer.provideMerge(BunServices.layer));

    const reply = await Effect.runPromise(
      Effect.gen(function* () {
        const actions = yield* actionsHere({
          cleanReader,
          skillsReader: newSkillsReader(),
          home: m.home,
          who: "spoke",
          untrust: (key) => {
            untrusted.push(key);
          },
        });

        return yield* (
          actions.get("leave")?.({
            key: KEY,
            fields: {},
            hasMore: false,
            via: "socket",
            hubUrl: Option.some(HUB),
          }) ?? Effect.die("no spoke action is called leave")
        );
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(Output, capture().output),
            machineLayer(m),
            fillsUp
          )
        )
      )
    );

    expect(untrusted).toEqual([KEY]);
    expect(recordedUp(m)).not.toContain(`--trust=${KEY}`);
    expect(existsSync(joinFile(m))).toBe(false);
    expect(startedUps(m)).toEqual([]);
    expect(reply).toEqual({ status: 200, body: { left: true } });
  });

  test("while a devbox up runs, it changes nothing and still trusts the hub", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    const before = readFileSync(recordFile(m), "utf-8");
    const { spoke, base } = await running(m);

    try {
      expect(await statusOf(ask(base, "update"))).toBe(202);
      expect(await statusOf(ask(base, "leave"))).toBe(409);
      expect(readFileSync(recordFile(m), "utf-8")).toBe(before);
      endRun(m, 0);
      expect(await statusOf(ask(base, "leave"))).toBe(202);
    } finally {
      await spoke.stop();
    }
  });
});

describe("devbox leave", () => {
  test("forgets the hub's key, address and join token, then runs devbox up without the spoke", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    recordHubUrl(m);
    m.respond = (argv) =>
      argv[SELF.length] === "up"
        ? { code: 0, stdout: "", stderr: "" }
        : undefined;

    const r = await devbox(
      { HOME: m.home },
      ["leave", `--trust=${KEY}`, "--hub-url", HUB],
      { machine: m }
    );

    expect(r.code).toBe(0);
    expect(existsSync(joinFile(m))).toBe(false);
    const flags = recordedUp(m);
    expect(flags.join(" ")).not.toMatch(/--trust|--hub-url|--spoke/u);
    expect(m.calls).toContainEqual([...SELF, "up", ...flags]);
    expect(`${r.out}${r.err}`).not.toContain(JOIN_TOKEN);
  });

  test("runs devbox up again while the spoke's unit still names the hub", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    m.respond = (argv) =>
      argv[SELF.length] === "up"
        ? { code: 1, stdout: "", stderr: "" }
        : undefined;

    const leave = async () =>
      await devbox({ HOME: m.home }, ["leave", `--trust=${KEY}`], {
        machine: m,
      });

    const first = await leave();
    expect(first.code).toBe(1);
    const again = await leave();
    expect(again.code).toBe(1);
    expect(again.err).not.toContain("already does not trust that hub");

    expect(m.calls.filter((argv) => argv[SELF.length] === "up")).toEqual([
      [...SELF, "up", ...recordedUp(m)],
      [...SELF, "up", ...recordedUp(m)],
    ]);
  });

  test("while a run a hub asked for goes, it changes nothing", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    const before = readFileSync(recordFile(m), "utf-8");
    const { spoke, base } = await running(m, `--trust=${OTHER}`);

    try {
      expect(await statusOf(ask(base, "update"))).toBe(202);
    } finally {
      await spoke.stop();
    }

    const r = await devbox({ HOME: m.home }, ["leave", `--trust=${OTHER}`], {
      machine: m,
    });

    expect(r.code).toBe(1);
    expect(r.err).toContain("a run a hub asked for is still going here");
    expect(readFileSync(recordFile(m), "utf-8")).toBe(before);
  });

  test("run again, it says the machine already left and runs nothing", async () => {
    const m = await setUp("--spoke", `--trust=${OTHER}`);
    const before = readFileSync(recordFile(m), "utf-8");
    const calls = m.calls.length;

    const r = await devbox({ HOME: m.home }, ["leave", `--trust=${KEY}`], {
      machine: m,
    });

    expect(r.code).toBe(0);
    expect(r.err).toContain("already does not trust that hub");
    expect(readFileSync(recordFile(m), "utf-8")).toBe(before);
    expect(m.calls.slice(calls)).not.toContainEqual(
      expect.arrayContaining(["up"])
    );
  });
});
