import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { briefly } from "@devbox/daemon/backup-here.ts";
import { whyWithoutPaths } from "@devbox/daemon/backup-why.ts";
import { halfHere, reportHere } from "@devbox/daemon/report.ts";
import { backupPaths } from "@devbox/machine/backup.ts";
import { Report } from "@devbox/machine/fleet.ts";
import type { BackupSetup } from "@devbox/machine/vitals.ts";
import { MAX_FRAME_BYTES, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { bytesOf, MAX_AGENT_LINE_BYTES } from "@devbox/machine/workspace.ts";
import { Option, Schema } from "effect";

import { cleanReader } from "../src/clean/reader.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { t3Reader } from "../src/machine/t3-reader.ts";
import type { FakeMachine } from "./support/host.ts";
import { makeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import { answerOf } from "./support/spoke.ts";
import {
  backUpOn,
  backupsOn,
  codeOf,
  emptyStorage,
  machineReaching,
  PLACE,
  sealedFor,
  setUpWith,
} from "./support/storage.ts";

const setUp = async (storage = emptyStorage()) => {
  const m = machineReaching(storage);
  expect(await codeOf(setUpWith(m, await sealedFor(m)))).toBe(0);
  m.units.delete("user:devbox-backup.service");

  return { m, storage };
};

const optionsFor = (m: FakeMachine) => ({
  devbox: { version: "0.1.0", commit: null },
  doctor: Option.none,
  home: m.home,
  t3: Option.none(),
  t3Host: "127.0.0.1",
  t3Port: 3773,
  cleanReader,
  skillsReader: newSkillsReader(),
  t3Reader,
});

const framesOf = async (m: FakeMachine) => {
  const { value: report } = await runWith(
    m,
    reportHere({ ...optionsFor(m), kind: "vm", trusts: () => [] }, null)
  );

  const { value: half } = await runWith(m, halfHere(optionsFor(m)));

  return { half: Option.getOrThrow(half), report };
};

const reported = async (m: FakeMachine) => {
  const { half, report } = await framesOf(m);

  return {
    half: Schema.decodeUnknownSync(WorkspaceFrame)(half).workspace.backupSetup,
    report: Schema.decodeUnknownSync(Report)(report).backupSetup,
  };
};

const restics = (m: FakeMachine) =>
  m.calls.filter(([command]) => command === "restic");

describe("what a run writes down for the hub", () => {
  test("is the newest seven snapshots, newest first, each with its size", async () => {
    const { m } = await setUp();

    await Array.fromAsync({ length: 9 }, async () => await codeOf(backUpOn(m)));

    const { snapshots } = await backupsOn(m);
    expect(snapshots.map(({ id }) => Number.parseInt(id, 16))).toEqual([
      9, 8, 7, 6, 5, 4, 3,
    ]);
    expect(snapshots.map(({ bytes }) => bytes)).toEqual([
      1008, 1007, 1006, 1005, 1004, 1003, 1002,
    ]);
  });

  test("from a restic that lists no sizes, asks for that of the newest alone and keeps those it asked before", async () => {
    const storage = emptyStorage();
    storage.listsSizes = false;
    const { m } = await setUp(storage);
    await backUpOn(m);
    await backUpOn(m);

    const { snapshots } = await backupsOn(m);

    expect(snapshots).toMatchObject([
      { bytes: 4096, id: "00000002" },
      { bytes: 4096, id: "00000001" },
    ]);
    expect(
      restics(m)
        .filter(([, verb]) => verb === "stats")
        .map((argv) => argv.at(-1))
    ).toEqual(["00000001", "00000002"]);
  });

  test("names no snapshot of another machine that shares the repository", async () => {
    const { m, storage } = await setUp();
    storage.buckets.get(PLACE.bucket)?.get(PLACE.folder)?.snapshots.push({
      at: "2026-12-30T03:00:00Z",
      host: "another",
      id: "ffffffff",
    });
    await backUpOn(m);
    const { snapshots } = await backupsOn(m);
    expect(snapshots).toHaveLength(1);
  });

  test("keeps the snapshots there are when one fails, says why, and forgets why once one works", async () => {
    const { m, storage } = await setUp();
    await backUpOn(m);
    storage.failsBackup = {
      code: 1,
      stderr: `Fatal: unable to save snapshot to ${storage.address}/${PLACE.bucket}: no space left on device\n`,
      stdout: "",
    };
    expect(await codeOf(backUpOn(m))).not.toBe(0);

    const failed = await backupsOn(m);
    expect(failed.snapshots).toHaveLength(1);
    expect(failed.why).toBe(
      "restic backup exited with 1: unable to save snapshot to [hidden] no space left on device"
    );

    storage.failsBackup = null;
    await backUpOn(m);
    expect(await backupsOn(m)).toMatchObject({ why: null });
  });
});

const ENV = {
  AWS_ACCESS_KEY_ID: PLACE.keyId,
  AWS_DEFAULT_REGION: "auto",
  AWS_SECRET_ACCESS_KEY: PLACE.secret,
  RESTIC_PASSWORD: PLACE.password,
  RESTIC_PASSWORD_FILE: "/home/someone/.config/devbox/backup/restic-password",
  RESTIC_REPOSITORY: "s3:https://storage.example.com/agent-backup/edge-7",
};

const SECRETS = [
  PLACE.keyId,
  PLACE.secret,
  PLACE.password,
  "storage.example.com",
  "agent-backup",
  "someone",
  "203.0.113.7",
  "projects",
];

const PLACES = [
  ...SECRETS.slice(0, 3),
  ENV.RESTIC_REPOSITORY,
  ENV.RESTIC_PASSWORD_FILE,
  "https://storage.example.com/agent-backup/edge-7/config",
  "storage.example.com",
  "203.0.113.7:443",
  "/home/someone/.claude/projects/a folder/x.jsonl",
  "~/.claude/projects/x.jsonl",
  "../someone/projects/x.jsonl",
  "file:///home/someone/projects",
  '"/home/someone/.claude/projects"',
  "(/home/someone/projects)",
];

const AROUND = [
  (each: string) => each,
  (each: string) => `open ${each}: permission denied`,
  (each: string) => `Fatal: unable to open ${each}\nsecond line`,
  (each: string) => `Stat(${each}) failed`,
  (each: string) => `[${each}]`,
  (each: string) => `at:${each}`,
  (each: string) => `file=${each}.`,
  (each: string) => `error: ${each}: ${each}`,
  (each: string) => `\u001B[31m${each}\u001B[0m`,
];

describe("why a backup failed", () => {
  test("names no value of the settings, no address and no path, wherever in what restic said it stands", () => {
    for (const place of PLACES) {
      for (const around of AROUND) {
        for (const asked of [
          { message: around(place) },
          { hint: around(place), message: "restic backup failed" },
        ]) {
          const why = whyWithoutPaths(asked, ENV);
          expect(SECRETS.filter((secret) => why.includes(secret))).toEqual([]);
          expect(why).toBe(stripVTControlCharacters(why));
          expect(why).not.toContain("\n");
          expect(why.length).toBeLessThanOrEqual(400);
        }
      }
    }
  });

  test("keeps the words that say what to do", () => {
    expect(
      whyWithoutPaths(
        {
          hint: "Load(<key/0>) failed\nFatal: wrong password or no key found\n",
          message: "restic backup failed with status 12",
        },
        ENV
      )
    ).toBe(
      "restic backup failed with status 12: wrong password or no key found"
    );
    expect(
      whyWithoutPaths(
        {
          message:
            "sqlite3 is not installed, run `sudo apt-get install sqlite3`",
        },
        ENV
      )
    ).toBe("sqlite3 is not installed, run `sudo apt-get install sqlite3`");
  });
});

describe("what a machine says of how its backups are set up", () => {
  test("is the same in a report, a half and an answer, holds no address, bucket or path, and asks no storage", async () => {
    const { m } = await setUp();
    await backUpOn(m);
    const asked = restics(m).length;
    const here = await backupsOn(m);
    const { half, report } = await reported(m);
    const answer = await answerOf(m);

    expect(half).toEqual(here);
    expect(report).toEqual(here);
    expect(answer.backupSetup).toEqual(here);
    expect(restics(m)).toHaveLength(asked);

    const said = JSON.stringify({ ...here, sealTo: "" });

    for (const each of [
      PLACE.bucket,
      PLACE.endpoint,
      PLACE.folder,
      PLACE.keyId,
      m.home,
      "/",
    ]) {
      expect(said).not.toContain(each);
    }
  });

  test("is nothing set up on a machine with no settings, and says it cannot start one with no systemd", async () => {
    expect(await backupsOn(makeMachine({ systemd: true }))).toMatchObject({
      off: false,
      place: null,
      running: false,
      snapshots: [],
      timer: "off",
      why: null,
    });
    expect(await backupsOn(makeMachine({ systemd: false }))).toMatchObject({
      place: null,
      timer: "none",
    });
  });

  test("still fits where the notes on the disk are far too long or not notes at all", async () => {
    const { m } = await setUp();
    const { notes } = backupPaths(m.home);
    const long = "ก".repeat(4000);

    writeFileSync(
      notes,
      JSON.stringify({
        snapshots: Array.from({ length: 900 }, (_, at) => ({
          at: "2026-12-30T03:00:00Z",
          bytes: at,
          id: long,
        })),
        takes: Array.from({ length: 900 }, () => long),
        why: long,
      })
    );

    const { half, report } = await framesOf(m);
    expect(bytesOf(half)).toBeLessThanOrEqual(MAX_AGENT_LINE_BYTES);
    expect(bytesOf(report)).toBeLessThanOrEqual(MAX_FRAME_BYTES);

    writeFileSync(notes, "{");
    expect(await backupsOn(m)).toMatchObject({ snapshots: [], why: null });
    rmSync(path.dirname(notes), { force: true, recursive: true });
    expect(await backupsOn(m)).toMatchObject({ place: "s3" });
  });

  test("in few words still says where they stand and why the last one failed", () => {
    const whole: BackupSetup = {
      off: false,
      place: "r2",
      running: false,
      sealTo: "a-made-up-key",
      snapshots: Array.from({ length: 7 }, (_, at) => ({
        at: "2026-12-30T03:00:00Z",
        bytes: 1,
        id: String(at),
      })),
      takes: ["claude", "codex"],
      timer: "on",
      why: "x".repeat(400),
    };

    expect(briefly(whole)).toEqual({
      ...whole,
      snapshots: whole.snapshots.slice(0, 2),
      takes: [],
      why: "x".repeat(120),
    });
  });
});
