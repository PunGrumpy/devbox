import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  placeOf,
  repositoryIn,
  SETUP_CODES,
  SETUP_STEPS,
} from "@devbox/machine/backup-settings.ts";
import type {
  BackupPlace,
  SetupStop,
} from "@devbox/machine/backup-settings.ts";
import { backupPaths } from "@devbox/machine/backup.ts";
import { BACKUP_SETTINGS, seal, unseal } from "@devbox/machine/seal.ts";
import { Option, Schema } from "effect";

import { envFile } from "./support/backup.ts";
import { write } from "./support/files.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { up } from "./support/run.ts";
import {
  backUpOn,
  backupsOn,
  codeOf,
  emptyStorage,
  machineReaching,
  PLACE,
  quickUp,
  sealedFor,
  sealToOf,
  settingsOn,
  setUpInTrouble,
  setUpWith,
} from "./support/storage.ts";
import type { Storage } from "./support/storage.ts";

const configOf = (m: FakeMachine) => backupPaths(m.home).dir;

const everythingUnder = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((entry) =>
    entry.isFile()
      ? [readFileSync(path.join(entry.parentPath, entry.name), "utf-8")]
      : []
  );

const wanted = {
  keyId: PLACE.keyId,
  password: PLACE.password,
  repository: repositoryIn(PLACE),
};

const stepsIn = (said: string) =>
  Object.entries(SETUP_STEPS).flatMap(([step, line]) =>
    said.split("\n").includes(line) ? [step] : []
  );

const OLDER_WORD = "an-older-word";

const OLD = {
  ...PLACE,
  folder: "before",
  keyId: "an-older-key-id",
  password: OLDER_WORD,
} satisfies BackupPlace;

const setUpByHand = (m: FakeMachine, storage: Storage) => {
  storage.keys.set(OLD.keyId, { secret: OLD.secret, mayWrite: true });
  storage.buckets
    .get(OLD.bucket)
    ?.set(OLD.folder, { password: OLD.password, snapshots: [] });

  const file = path.join(configOf(m), "restic-password");

  envFile(
    m.home,
    [
      `RESTIC_REPOSITORY=${repositoryIn(OLD)}`,
      `RESTIC_PASSWORD_FILE=${file}`,
      `AWS_ACCESS_KEY_ID=${OLD.keyId}`,
      `AWS_SECRET_ACCESS_KEY=${OLD.secret}`,
      "AWS_DEFAULT_REGION=auto",
      "RESTIC_HOST=edge-seven",
      "",
    ].join("\n")
  );
  write(file, `${OLD.password}\n`);
};

describe("devbox backup setup", () => {
  test("opens the settings, tries them, keeps them, puts the timer in place and starts the first backup", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    const ran = await setUpWith(m, await sealedFor(m));

    expect(ran.err).toContain(SETUP_STEPS.started);
    expect(ran.code).toBe(0);
    expect(stepsIn(ran.err)).toEqual(Object.keys(SETUP_STEPS));
    expect(settingsOn(m)).toEqual(wanted);
    expect(m.units.get("user:devbox-backup.timer")).toEqual({
      active: true,
      enabled: true,
    });
    expect(await backupsOn(m)).toMatchObject({
      off: false,
      place: "s3",
      running: true,
      timer: "on",
      why: null,
    });
    expect(await codeOf(backUpOn(m))).toBe(0);
    expect(await backupsOn(m)).toMatchObject({
      snapshots: [
        { at: "2026-11-30T20:31:07.691Z", bytes: 1000, id: "00000001" },
      ],
      takes: ["claude", "agents"],
    });
  });

  test("leaves the settings and the password to their owner alone", async () => {
    const m = machineReaching(emptyStorage());
    await setUpWith(m, await sealedFor(m));

    for (const name of ["env", "restic-password"]) {
      expect(statSync(path.join(configOf(m), name)).mode % 0o1000).toBe(0o600);
    }

    expect(statSync(backupPaths(m.home).sealKey).mode % 0o1000).toBe(0o600);
  });

  test("says neither the keys nor the password, in what it prints or on a command line", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    const good = await setUpWith(m, await sealedFor(m));
    storage.keys.clear();
    const bad = await setUpWith(m, await sealedFor(m));
    const said = [good.out, good.err, bad.out, bad.err, ...m.calls.flat()];

    for (const secret of [PLACE.secret, PLACE.password, PLACE.keyId]) {
      expect(said.filter((text) => text.includes(secret))).toEqual([]);
    }
  });
});

interface Broken {
  readonly stop: SetupStop;
  readonly how: (storage: Storage, m: FakeMachine) => void;
}

const BROKEN: readonly Broken[] = [
  {
    stop: "no-answer",
    how: (storage) => {
      storage.up = false;
    },
  },
  {
    stop: "keys-refused",
    how: (storage) => {
      storage.keys.clear();
    },
  },
  {
    stop: "keys-refused",
    how: (storage) => {
      storage.keys.set(PLACE.keyId, { secret: PLACE.secret, mayWrite: false });
    },
  },
  {
    stop: "no-bucket",
    how: (storage) => {
      storage.buckets.delete(PLACE.bucket);
    },
  },
  {
    stop: "wrong-password",
    how: (storage) => {
      storage.buckets
        .get(PLACE.bucket)
        ?.set(PLACE.folder, { password: "another", snapshots: [] });
    },
  },
  {
    stop: "no-tools",
    how: (_, m) => {
      m.binaries.delete("restic");
    },
  },
];

describe("settings that do not work", () => {
  test.each(BROKEN)(
    "stop at $stop, and change nothing",
    async ({ how, stop }) => {
      const storage = emptyStorage();
      const m = machineReaching(storage);
      setUpByHand(m, storage);
      const before = everythingUnder(configOf(m)).toSorted();
      const sealed = await sealedFor(m);
      how(storage, m);

      const ran = await setUpWith(m, sealed);

      expect(ran.code).toBe(SETUP_CODES[stop]);
      expect(stepsIn(ran.err)).toEqual(["opened"]);
      expect(everythingUnder(configOf(m)).toSorted()).toEqual(before);
      expect(m.units.has("user:devbox-backup.timer")).toBe(false);
    }
  );

  test("can be tried again with the same seal once what stopped them is mended", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    const sealed = await sealedFor(m);
    storage.up = false;
    expect(await codeOf(setUpWith(m, sealed))).toBe(SETUP_CODES["no-answer"]);
    storage.up = true;

    expect(await codeOf(setUpWith(m, sealed))).toBe(0);
  });
});

describe("a password that was there before", () => {
  test("stays, with the settings it opened backups for, and the new one goes beside it", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    setUpByHand(m, storage);
    const old = readFileSync(path.join(configOf(m), "env"), "utf-8");

    expect(await codeOf(setUpWith(m, await sealedFor(m)))).toBe(0);

    const kept = everythingUnder(configOf(m));
    expect(kept).toContain(`${OLD.password}\n`);
    expect(kept).toContain(old);
    expect(settingsOn(m)).toEqual(wanted);
    expect(
      readFileSync(path.join(configOf(m), "restic-password"), "utf-8")
    ).toBe(`${OLD.password}\n`);
  });

  test("is used again when it is the same one", async () => {
    const m = machineReaching(emptyStorage());
    await setUpWith(m, await sealedFor(m));
    await setUpWith(m, await sealedFor(m, { ...PLACE, folder: "elsewhere" }));

    expect(
      readdirSync(configOf(m)).filter((name) => name.startsWith("restic-"))
    ).toEqual(["restic-password"]);
  });

  test("keeps the name the backups were filed under", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    setUpByHand(m, storage);
    await setUpWith(m, await sealedFor(m));

    expect(readFileSync(path.join(configOf(m), "env"), "utf-8")).toContain(
      "RESTIC_HOST='edge-seven'\n"
    );
  });
});

describe("sealed settings", () => {
  test("are kept once: the same seal does not open after that", async () => {
    const m = machineReaching(emptyStorage());
    const sealed = await sealedFor(m);
    expect(await codeOf(setUpWith(m, sealed))).toBe(0);
    await setUpWith(m, await sealedFor(m, { ...PLACE, folder: "newer" }));

    expect(await codeOf(setUpWith(m, sealed))).toBe(SETUP_CODES.unopened);
    expect(settingsOn(m).repository).toEndWith("/newer");
  });

  test("open on no other machine", async () => {
    const storage = emptyStorage();
    const [one, other] = [machineReaching(storage), machineReaching(storage)];

    expect(await codeOf(setUpWith(other, await sealedFor(one)))).toBe(
      SETUP_CODES.unopened
    );
    expect(settingsOn(other)).toEqual({});
  });

  test.each([
    { name: BACKUP_SETTINGS, project: "" },
    { name: "", project: BACKUP_SETTINGS },
    { name: "TOKEN", project: "web" },
  ])(
    "open as no secret of a project, and the secret %j opens as none of them",
    async (at) => {
      const m = machineReaching(emptyStorage());
      const sealTo = await sealToOf(m);
      const text = JSON.stringify(PLACE);

      const { key } = readJson(
        Schema.Struct({ key: Schema.String }),
        readFileSync(backupPaths(m.home).sealKey, "utf-8")
      );

      const asSettings = await seal(sealTo, BACKUP_SETTINGS, text);
      const asSecret = await seal(sealTo, at, text);

      const opens = async () => {
        try {
          return await unseal({ key, sealTo }, at, asSettings);
        } catch {
          return "refused";
        }
      };

      expect(await opens()).toBe("refused");
      expect(await codeOf(setUpWith(m, asSecret))).toBe(SETUP_CODES.unopened);
    }
  );

  test.each([
    { ...PLACE, RESTIC_PASSWORD_COMMAND: "touch /tmp/x" },
    { ...PLACE, endpoint: "http://storage.example.com" },
    { ...PLACE, endpoint: "https://storage.example.com/other" },
    { ...PLACE, endpoint: "https://me:word@storage.example.com" },
    { ...PLACE, endpoint: "rest:https://storage.example.com" },
    { ...PLACE, endpoint: "/srv/backups" },
    { ...PLACE, bucket: "a/../b" },
    { ...PLACE, bucket: "-o" },
    { ...PLACE, folder: ".." },
    { ...PLACE, folder: "a/b" },
    { ...PLACE, region: "auto\nRESTIC_PASSWORD_COMMAND=id" },
    { ...PLACE, keyId: "id\nRESTIC_PASSWORD_COMMAND=id" },
    { ...PLACE, keyId: "it's" },
    { ...PLACE, secret: "a b" },
    { ...PLACE, secret: "a\r" },
    { ...PLACE, password: "a\nb" },
    { ...PLACE, password: " a" },
    { ...PLACE, password: "a\u0000b" },
    { ...PLACE, password: "a\u2028b" },
    { ...PLACE, password: "" },
  ])("that hold what a backup cannot use are refused: %j", (place) => {
    expect(placeOf(JSON.stringify(place))).toEqual(Option.none());
  });

  test("of any other shape are refused too", () => {
    const { password: _, ...without } = PLACE;

    for (const each of ["", "null", "[]", JSON.stringify(without)]) {
      expect(placeOf(each)).toEqual(Option.none());
    }

    expect(placeOf(JSON.stringify(PLACE))).toEqual(Option.some(PLACE));
  });

  test("whose keys hold what a shell would run are kept as text", async () => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    const secret = '$(id)`id`"#;&|\\$HOME';
    storage.keys.set(PLACE.keyId, { secret, mayWrite: true });

    const settings = await sealedFor(m, { ...PLACE, secret });

    expect(await codeOf(setUpWith(m, settings))).toBe(0);
    expect(
      readFileSync(path.join(configOf(m), "env"), "utf-8").split("\n")
    ).toContain(`AWS_SECRET_ACCESS_KEY='${secret}'`);
  });
});

const steps = async () => {
  const storage = emptyStorage();
  const m = machineReaching(storage);
  setUpByHand(m, storage);
  quickUp(m);
  const { steps: counted } = await setUpInTrouble(m, await sealedFor(m));

  return counted;
};

const counted = await steps();

const upTo = (most: number) => Array.from({ length: most }, (_, i) => i + 1);

const worksAfter = async (how: "fail" | "kill", at: number, half: boolean) => {
  const storage = emptyStorage();
  const m = machineReaching(storage);
  setUpByHand(m, storage);
  quickUp(m);
  const { password, repository } = settingsOn(m);
  await setUpInTrouble(m, await sealedFor(m), { at, half, how });

  const now = settingsOn(m);

  expect([
    { password, repository },
    { password: PLACE.password, repository: repositoryIn(PLACE) },
  ]).toContainEqual({ password: now.password, repository: now.repository });
  expect(everythingUnder(configOf(m))).toContain(`${OLD.password}\n`);

  storage.buckets.get(PLACE.bucket)?.forEach((folder) => {
    expect([OLD.password, PLACE.password]).toContain(folder.password);
  });

  m.processes = [];
  expect(await codeOf(setUpWith(m, await sealedFor(m)))).toBe(0);
  expect(settingsOn(m)).toEqual(wanted);
};

describe("a machine something goes wrong on", () => {
  test("has steps for something to go wrong at", () => {
    expect(counted.kill).toBeGreaterThan(10);
    expect(counted.fail).toBeGreaterThan(10);
  });

  test.each(upTo(counted.kill))(
    "and dies at change %i backs up to one of the two places, and takes the settings after",
    async (at) => {
      await worksAfter("kill", at, false);
      await worksAfter("kill", at, true);
    }
  );

  test.each(upTo(counted.fail))(
    "where step %i fails does so too",
    async (at) => {
      await worksAfter("fail", at, false);
      await worksAfter("fail", at, true);
    }
  );
});

describe("backups someone turned off", () => {
  test("stay off when devbox up runs again, and come back with the settings that were kept", async () => {
    const m = machineReaching(emptyStorage());
    await setUpWith(m, await sealedFor(m));
    m.units.set("user:devbox-backup.timer", { active: false, enabled: false });
    await Bun.write(backupPaths(m.home).turnedOff, "");

    const again = await up(m);
    expect(again.code).toBe(0);
    expect(again.err).toContain("skipped backups: turned off on the hub");
    expect(await backupsOn(m)).toMatchObject({
      off: true,
      place: "s3",
      timer: "off",
    });

    expect(await codeOf(setUpWith(m, ""))).toBe(0);
    expect(existsSync(backupPaths(m.home).turnedOff)).toBe(false);
    expect(await backupsOn(m)).toMatchObject({ off: false, timer: "on" });
    expect(settingsOn(m)).toEqual(wanted);
  });
});
