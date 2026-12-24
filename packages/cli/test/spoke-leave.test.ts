import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { actionsHere } from "@devbox/daemon/actions.ts";
import { forgetHub } from "@devbox/daemon/leave.ts";
import { Output } from "@devbox/machine/output.ts";
import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import type { Do } from "@devbox/machine/signed.ts";
import { BunServices } from "@effect/platform-bun";
import {
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
  PlatformError,
  Schema,
} from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { endRun, makeMachine, SELF } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { capture, devbox, machineLayer, start, withT3 } from "./support/run.ts";

type Machine = ReturnType<typeof makeMachine>;

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);
const OTHER = publicKeyOf(generateKeyPairSync("ed25519").privateKey);
const HUB = "https://hub.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";

const ChallengeSchema = Schema.Struct({ nonce: Schema.String });
const RecordSchema = Schema.Struct({ up: Schema.Array(Schema.String) });

const up = async (m: Machine, ...args: readonly string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const machineFile = (m: Machine) =>
  path.join(m.home, ".config/devbox/machine.json");

const joinFile = (m: Machine) => path.join(m.home, ".config/devbox/hub-join");

const spokeUnit = (m: Machine) =>
  path.join(m.home, ".config/systemd/user/devbox-spoke.service");

const t3Unit = (m: Machine) =>
  path.join(m.home, ".config/systemd/user/t3code.service");

const recorded = (m: Machine) =>
  readJson(RecordSchema, readFileSync(machineFile(m), "utf-8")).up;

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

const waitForSpoke = async (err: () => string, attempts = 100) => {
  if (attempts <= 0 || err().includes("spoke:")) {
    return;
  }

  await Bun.sleep(20);
  await waitForSpoke(err, attempts - 1);
};

const running = async (m: Machine, keys: readonly string[]) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), ...keys.map((k) => `--trust=${k}`)],
    { machine: m }
  );

  await waitForSpoke(() => spoke.err());

  return { spoke, base: `http://127.0.0.1:${port}` };
};

const ask = async (base: string, action: Do) => {
  const challenge = await fetch(`${base}/api/challenge`);
  const { nonce } = readJson(ChallengeSchema, await challenge.text());
  const signed = signRequest(hubKey, new Date(), nonce, action);

  const answered = await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...signed.headers },
    body: signed.body,
  });

  return answered.status;
};

const recordHubUrl = (m: Machine) => {
  writeFileSync(
    machineFile(m),
    JSON.stringify({
      ...JSON.parse(readFileSync(machineFile(m), "utf-8")),
      up: [...recorded(m), "--hub-url", HUB],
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
    const before = recorded(m);
    const t3 = readFileSync(t3Unit(m), "utf-8");
    const { spoke, base } = await running(m, [KEY]);

    try {
      expect(await ask(base, "leave")).toBe(202);

      const flags = before.filter(
        (arg) => arg !== `--trust=${KEY}` && arg !== "--spoke"
      );

      expect(recorded(m)).toEqual(flags);
      expect(startedUps(m)).toEqual([flags]);
      expect(spoke.err()).toContain("a hub asked this machine to leave it");

      endRun(m, 0);
      expect(await ask(base, "update")).toBe(403);

      const done = await up(m, ...flags);
      expect(done.err).toContain("removed devbox-spoke.service");
      expect(existsSync(spokeUnit(m))).toBe(false);
      expect(readFileSync(t3Unit(m), "utf-8")).toBe(t3);
      expect(recorded(m)).toEqual(flags);
    } finally {
      await spoke.stop();
    }
  });

  test("keeps the spoke and every other hub's key", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    const { spoke, base } = await running(m, [KEY, OTHER]);

    try {
      expect(await ask(base, "leave")).toBe(202);
      expect(recorded(m)).toContain("--spoke");
      expect(recorded(m)).toContain(`--trust=${OTHER}`);
      expect(recorded(m)).not.toContain(`--trust=${KEY}`);

      const [flags = []] = startedUps(m);
      endRun(m, 0);
      const done = await up(m, ...flags);
      expect(readFileSync(spokeUnit(m), "utf-8")).toContain(OTHER);
      expect(readFileSync(spokeUnit(m), "utf-8")).not.toContain(KEY);
      expect(done.code).toBe(0);
    } finally {
      await spoke.stop();
    }
  });

  test("stays left when the devbox up of the leave failed and the spoke starts again", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    const first = await running(m, [KEY, OTHER]);
    expect(await ask(first.base, "leave")).toBe(202);
    endRun(m, 1);
    await first.spoke.stop();
    expect(readFileSync(spokeUnit(m), "utf-8")).toContain(KEY);

    const { spoke, base } = await running(m, [KEY, OTHER]);

    try {
      expect(spoke.err()).toContain("taking requests from 1 hub key");
      expect(await ask(base, "update")).toBe(403);
    } finally {
      await spoke.stop();
    }
  });

  test("keeps its join token when the disk has no room to drop its flags", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    recordHubUrl(m);
    const before = recorded(m);

    const forgot = await Effect.runPromise(
      forgetHub(m.home, before, { key: KEY, hubUrl: Option.some(HUB) }).pipe(
        Effect.option,
        Effect.provide(Layer.merge(machineLayer(m), fullDisk))
      )
    );

    expect(Option.isNone(forgot)).toBe(true);
    expect(recorded(m)).toEqual(before);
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
            via: "socket",
            hubUrl: Option.some(HUB),
          })
        );

        yield* Effect.promise(async () => await forgotten.promise);
        yield* Fiber.interrupt(asked);
      }).pipe(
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
    expect(startedUps(m)).toEqual([[...recorded(m)]]);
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
            via: "socket",
            hubUrl: Option.some(HUB),
          }) ?? Effect.die("no spoke action is called leave")
        );
      }).pipe(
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
    expect(recorded(m)).not.toContain(`--trust=${KEY}`);
    expect(existsSync(joinFile(m))).toBe(false);
    expect(startedUps(m)).toEqual([]);
    expect(reply).toEqual({ status: 200, body: { left: true } });
  });

  test("while a devbox up runs, it changes nothing and still trusts the hub", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`);
    const before = readFileSync(machineFile(m), "utf-8");
    const { spoke, base } = await running(m, [KEY]);

    try {
      expect(await ask(base, "update")).toBe(202);
      expect(await ask(base, "leave")).toBe(409);
      expect(readFileSync(machineFile(m), "utf-8")).toBe(before);
      endRun(m, 0);
      expect(await ask(base, "leave")).toBe(202);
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
    const flags = recorded(m);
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
      [...SELF, "up", ...recorded(m)],
      [...SELF, "up", ...recorded(m)],
    ]);
  });

  test("while a run a hub asked for goes, it changes nothing", async () => {
    const m = await setUp("--spoke", `--trust=${KEY}`, `--trust=${OTHER}`);
    const before = readFileSync(machineFile(m), "utf-8");
    const { spoke, base } = await running(m, [KEY, OTHER]);

    try {
      expect(await ask(base, "update")).toBe(202);
    } finally {
      await spoke.stop();
    }

    const r = await devbox({ HOME: m.home }, ["leave", `--trust=${OTHER}`], {
      machine: m,
    });

    expect(r.code).toBe(1);
    expect(r.err).toContain("a run a hub asked for is still going here");
    expect(readFileSync(machineFile(m), "utf-8")).toBe(before);
  });

  test("run again, it says the machine already left and runs nothing", async () => {
    const m = await setUp("--spoke", `--trust=${OTHER}`);
    const before = readFileSync(machineFile(m), "utf-8");
    const calls = m.calls.length;

    const r = await devbox({ HOME: m.home }, ["leave", `--trust=${KEY}`], {
      machine: m,
    });

    expect(r.code).toBe(0);
    expect(r.err).toContain("already does not trust that hub");
    expect(readFileSync(machineFile(m), "utf-8")).toBe(before);
    expect(m.calls.slice(calls)).not.toContainEqual(
      expect.arrayContaining(["up"])
    );
  });
});
