import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  BACKUP_ACT_REFUSED,
  BACKUP_NOT_STARTED,
  BACKUP_SETTINGS_REFUSED,
  BACKUP_STILL_ON,
  BACKUP_UNOPENED,
  NO_BACKUP_SETTINGS,
  NO_BACKUP_TIMER,
  SETUP_STEPS,
  SNAPSHOT_REFUSED,
} from "@devbox/machine/backup-settings.ts";
import { backupPaths } from "@devbox/machine/backup.ts";
import { ALREADY_RUNNING } from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { endRun } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { ask, readAnswer, running, send, signedFor } from "./support/spoke.ts";
import {
  backUpOn,
  codeOf,
  emptyStorage,
  machineReaching,
  PLACE,
  sealedFor,
  settingsOn,
  setUpWith,
} from "./support/storage.ts";

const Started = Schema.Struct({ asked: Schema.Boolean, run: Schema.String });

const Chunk = Schema.Struct({
  lines: Schema.Array(Schema.String),
  status: Schema.String,
  code: Schema.NullOr(Schema.Number),
});

type Spoke = Awaited<ReturnType<typeof running>>;

const stops: Spoke["spoke"]["stop"][] = [];

afterEach(async () => {
  await Promise.all(
    stops.splice(0).map(async (stop) => {
      await stop();
    })
  );
});

const spokeOn = async (m: FakeMachine) => {
  const it = await running(m);
  stops.push(it.spoke.stop);

  return it;
};

const asks = async ({ base }: Pick<Spoke, "base">, fields: Fields) => {
  const response = await ask(base, "backup-memory", fields);
  const text = await response.text();

  return { status: response.status, text: text.trim() };
};

const statusIn = async (asked: Promise<{ readonly status: number }>) => {
  const { status } = await asked;

  return status;
};

const setupOn = async ({ base }: Pick<Spoke, "base">) => {
  const { backupSetup } = await readAnswer(base);

  return backupSetup;
};

const runsOn = async ({ base }: Pick<Spoke, "base">) => {
  const { runs } = await readAnswer(base);

  return runs;
};

const refused = (status: number, error: string) => ({
  status,
  text: JSON.stringify({ error }),
});

const startedRun = ({ status, text }: { status: number; text: string }) => {
  expect({ status, text }).toMatchObject({ status: 202 });

  return readJson(Started, text).run;
};

const finished = async (m: FakeMachine) => {
  const input = m.detached.at(-1)?.input ?? "";
  m.processes = [];
  const ran = await setUpWith(m, input);
  endRun(m, ran.code, `${ran.out}${ran.err}`);

  return ran.code;
};

const setUpOn = async (m: FakeMachine) => {
  expect(await codeOf(setUpWith(m, await sealedFor(m)))).toBe(0);
  m.units.delete("user:devbox-backup.service");
};

describe("a hub that asks to turn backups on", () => {
  test("starts one run with the sealed settings as its input, whose log says how far it is", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    const settings = await sealedFor(m);
    const run = startedRun(await asks(spoke, { act: "turn-on", settings }));
    const [started] = m.detached;

    expect(started?.argv.slice(-2)).toEqual(["backup", "setup"]);
    expect(started?.input).toBe(settings);
    expect(existsSync(`${started?.log}.in`)).toBe(false);
    expect(await runsOn(spoke)).toMatchObject([
      { id: run, status: "running", what: "backup" },
    ]);

    expect(await finished(m)).toBe(0);

    const log = await ask(spoke.base, "log", { run, from: "0" });
    const read = readJson(Chunk, await log.text());
    expect(read).toMatchObject({ code: 0, status: "ok" });
    expect(
      Object.values(SETUP_STEPS).filter((step) => !read.lines.includes(step))
    ).toEqual([]);

    const answer = await readAnswer(spoke.base);
    expect(answer.backup).toEqual({ last: "never" });
    expect(answer.backupSetup).toMatchObject({
      off: false,
      place: "s3",
      running: true,
      timer: "on",
    });
  });

  test("leaves the sealed settings in no log, no run record and on no command line", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    const settings = await sealedFor(m);
    startedRun(await asks(spoke, { act: "turn-on", settings }));
    const [started] = m.detached;

    if (started === undefined) {
      throw new Error("nothing started");
    }

    const record = started.log.replace(/\.log$/u, ".json");

    const said = [
      spoke.spoke.out(),
      spoke.spoke.err(),
      readFileSync(record, "utf-8"),
      ...m.calls.flat(),
    ];

    expect(spoke.spoke.err()).toContain("asked to turn nightly backups on");
    expect(said.filter((text) => text.includes(settings))).toEqual([]);
  });

  test("is refused settings sealed for another machine, sealed before the last ones were kept, or that hold a setting no backup needs, and starts nothing", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    const elsewhere = await sealedFor(machineReaching(emptyStorage()));

    const odd = await sealedFor(m, {
      ...PLACE,
      region: "auto\nRESTIC_PASSWORD_COMMAND=id",
    });

    expect(await asks(spoke, { act: "turn-on", settings: elsewhere })).toEqual(
      refused(409, BACKUP_UNOPENED)
    );
    expect(await asks(spoke, { act: "turn-on", settings: odd })).toEqual(
      refused(400, BACKUP_SETTINGS_REFUSED)
    );

    const settings = await sealedFor(m);
    startedRun(await asks(spoke, { act: "turn-on", settings }));
    expect(await finished(m)).toBe(0);
    expect(await asks(spoke, { act: "turn-on", settings })).toEqual(
      refused(409, BACKUP_UNOPENED)
    );
    expect(m.detached).toHaveLength(1);
  });

  test("twice at once starts one run, and the signed request sent again starts none", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    const settings = await sealedFor(m);

    const signed = await signedFor(spoke.base, "backup-memory", {
      act: "turn-on",
      settings,
    });

    const answers = await Promise.all([
      send(spoke.base, signed),
      asks(spoke, { act: "turn-on", settings }),
      send(spoke.base, signed),
    ]);

    expect(
      answers.map(({ status }) => status).filter((s) => s === 202)
    ).toEqual([202]);
    expect(m.detached).toHaveLength(1);
    expect(await asks(spoke, { act: "turn-on", settings })).toEqual(
      refused(409, ALREADY_RUNNING)
    );
  });

  test("with no settings gets the ones the machine kept, or is told there are none", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);

    expect(await asks(spoke, { act: "turn-on" })).toEqual(
      refused(409, NO_BACKUP_SETTINGS)
    );

    await setUpOn(m);
    expect(await statusIn(asks(spoke, { act: "turn-off" }))).toBe(200);
    startedRun(await asks(spoke, { act: "turn-on" }));
    expect(m.detached.at(-1)?.input).toBeUndefined();
    expect(await finished(m)).toBe(0);
    expect(settingsOn(m).keyId).toBe(PLACE.keyId);
    expect(await setupOn(spoke)).toMatchObject({
      off: false,
      timer: "on",
    });
  });

  test("on a machine with no systemd is told before anything is opened", async () => {
    const m = machineReaching(emptyStorage(), { systemd: false });
    const spoke = await spokeOn(m);
    const settings = await sealedFor(m);

    expect(await asks(spoke, { act: "turn-on", settings })).toEqual(
      refused(409, NO_BACKUP_TIMER)
    );
    expect(await setupOn(spoke)).toMatchObject({ timer: "none" });
  });
});

describe("a hub that asks for a backup now", () => {
  test("starts the unit the timer starts, and takes an apply meanwhile", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    await setUpOn(m);

    expect(await asks(spoke, { act: "run" })).toEqual({
      status: 202,
      text: '{"asked":true}',
    });
    expect(m.calls).toContainEqual([
      "systemctl",
      "--user",
      "start",
      "devbox-backup.service",
      "--no-block",
    ]);
    expect(m.detached).toEqual([]);
    expect(await setupOn(spoke)).toMatchObject({ running: true });
    expect(
      await statusIn(
        ask(spoke.base, "apply", {
          agents: "claude",
          apps: "none",
          tools: "none",
        })
      )
    ).toBe(202);
  });

  test("is told why when nothing is set up, they are off, no unit is there or systemd does not start it", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    expect(await asks(spoke, { act: "run" })).toEqual(
      refused(409, NO_BACKUP_SETTINGS)
    );

    await setUpOn(m);
    const { respond } = m;

    m.respond = (argv, env) =>
      argv.includes("start")
        ? { code: 1, stderr: "Failed to start", stdout: "" }
        : respond(argv, env);
    expect(await asks(spoke, { act: "run" })).toEqual(
      refused(502, BACKUP_NOT_STARTED)
    );

    m.respond = respond;
    expect(await statusIn(asks(spoke, { act: "turn-off" }))).toBe(200);
    expect(await asks(spoke, { act: "run" })).toEqual(
      refused(409, NO_BACKUP_SETTINGS)
    );

    const bare = machineReaching(emptyStorage());
    await setUpOn(bare);
    await Bun.file(
      path.join(bare.home, ".config/systemd/user/devbox-backup.timer")
    ).delete();
    expect(await asks(await spokeOn(bare), { act: "run" })).toEqual(
      refused(409, NO_BACKUP_TIMER)
    );
  });
});

describe("a hub that asks to bring a backup back", () => {
  test("gets it in a new folder of the home, named after the run", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    await setUpOn(m);
    expect(await codeOf(backUpOn(m))).toBe(0);
    const backupSetup = await setupOn(spoke);
    const snapshot = backupSetup?.snapshots[0]?.id ?? "";
    const run = startedRun(await asks(spoke, { act: "restore", snapshot }));

    expect(m.detached.at(-1)?.argv.slice(-5)).toEqual([
      "backup",
      "restore",
      path.join(m.home, `restored-${run}`),
      "--snapshot",
      snapshot,
    ]);
    expect(await runsOn(spoke)).toMatchObject([{ id: run, what: "restore" }]);
  });

  test("names a snapshot by its id alone, and only where backups are set up", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    expect(await asks(spoke, { act: "restore", snapshot: "0000abcd" })).toEqual(
      refused(409, NO_BACKUP_SETTINGS)
    );

    await setUpOn(m);

    const odd = await Array.fromAsync(
      ["", "--target=/", "-v", "a b", "a;id", "../a"],
      async (snapshot) => await asks(spoke, { act: "restore", snapshot })
    );

    expect(odd).toEqual(odd.map(() => refused(400, SNAPSHOT_REFUSED)));
    expect(await asks(spoke, { act: "restore" })).toEqual(
      refused(400, SNAPSHOT_REFUSED)
    );
    expect(m.detached).toEqual([]);
  });
});

describe("a hub that asks to turn backups off", () => {
  test("stops the timer, and leaves the settings, the password and every backup", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    const spoke = await spokeOn(m);
    await setUpOn(m);
    const before = settingsOn(m);
    const backupSetup = await setupOn(spoke);

    expect(await asks(spoke, { act: "turn-off" })).toEqual({
      status: 200,
      text: '{"asked":true}',
    });
    expect(settingsOn(m)).toEqual(before);
    expect(storage.buckets.get(PLACE.bucket)?.has(PLACE.folder)).toBe(true);
    expect(m.units.get("user:devbox-backup.timer")).toMatchObject({
      active: false,
      enabled: false,
    });

    const after = await readAnswer(spoke.base);
    expect(after.backup).toBeUndefined();
    expect(after.backupSetup).toMatchObject({
      off: true,
      place: "s3",
      timer: "off",
    });
    expect(after.backupSetup?.sealTo).not.toBe(backupSetup?.sealTo);
  });

  test("is told they stay on when systemd does not stop the timer", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    await setUpOn(m);
    const { respond } = m;

    m.respond = (argv, env) =>
      argv.includes("disable")
        ? { code: 1, stderr: "Failed to disable", stdout: "" }
        : respond(argv, env);

    expect(await asks(spoke, { act: "turn-off" })).toEqual(
      refused(502, BACKUP_STILL_ON)
    );
    expect(existsSync(backupPaths(m.home).turnedOff)).toBe(false);
    expect(await setupOn(spoke)).toMatchObject({
      off: false,
      timer: "on",
    });
  });

  test("is refused while the machine turns them on", async () => {
    const m = machineReaching(emptyStorage());
    const spoke = await spokeOn(m);
    await setUpOn(m);
    startedRun(
      await asks(spoke, { act: "turn-on", settings: await sealedFor(m) })
    );
    expect(await asks(spoke, { act: "turn-off" })).toEqual(
      refused(409, ALREADY_RUNNING)
    );
  });
});

test("a hub that asks for anything else about backups is refused", async () => {
  const m = machineReaching(emptyStorage());
  const spoke = await spokeOn(m);

  const answers = await Array.fromAsync(
    [{}, { act: "" }, { act: "delete" }, { act: "setup" }],
    async (fields) => await asks(spoke, fields)
  );

  expect(answers).toEqual(answers.map(() => refused(400, BACKUP_ACT_REFUSED)));
});

test("a machine whose key file is broken makes another, which it tells the hub", async () => {
  const m = machineReaching(emptyStorage());
  const spoke = await spokeOn(m);
  const file = backupPaths(m.home).sealKey;
  const before = await setupOn(spoke);
  writeFileSync(file, "{");
  const after = await setupOn(spoke);

  expect(before?.sealTo).toBeString();
  expect(after?.sealTo).toBeString();
  expect(after?.sealTo).not.toBe(before?.sealTo);
});
