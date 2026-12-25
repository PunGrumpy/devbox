import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";

import { ALPHA, BETA, makeFixture, query } from "./support/fixture.ts";
import type { Fixture } from "./support/fixture.ts";
import { migrate } from "./support/run.ts";

const CLI = path.join(import.meta.dir, "..", "src", "cli.ts");

const moveBeta = (f: Fixture) => [
  "migrate",
  "move-threads",
  "--db",
  f.db,
  "--to",
  ALPHA,
  "--from",
  BETA,
  "--apply",
  "--yes",
];

const threads = (db: string) =>
  query(
    db,
    "SELECT * FROM orchestration_v2_projection_threads ORDER BY thread_id"
  );

const onFullDisk = async (f: Fixture, args: readonly string[]) => {
  const child = Bun.spawn(
    [
      "sh",
      "-c",
      `trap '' XFSZ; ulimit -f 32; exec "$@"`,
      "sh",
      process.execPath,
      CLI,
      ...args,
    ],
    { env: f.env, stderr: "pipe", stdout: "ignore" }
  );

  const err = await new Response(child.stderr).text();

  return { err, code: await child.exited };
};

describe("a disk with no room for the backup", () => {
  let f: Fixture;
  let before: Buffer;
  let r: Awaited<ReturnType<typeof onFullDisk>>;

  beforeAll(async () => {
    f = makeFixture();
    before = readFileSync(f.db);
    r = await onFullDisk(f, moveBeta(f));
  }, 60_000);

  test("stops the write and leaves nothing that looks like a backup", () => {
    expect(r.code).toBe(1);
    expect(r.err).toContain("quick_check before");
    expect(readFileSync(f.db).equals(before)).toBe(true);
    expect(readdirSync(f.backups)).toEqual([]);
  });

  test("is named as the reason", () => {
    expect(r.err).toMatch(/Error: backup to .* failed: .*disk/u);
  });
});

const leaveLog = (db: string) => {
  const emptied = `${db}-emptied`;
  copyFileSync(db, emptied);
  const conn = new Database(emptied, { strict: true });
  conn.run("PRAGMA journal_mode = WAL");
  conn.run("DELETE FROM orchestration_v2_projection_threads");

  for (const log of ["-wal", "-shm"]) {
    copyFileSync(`${emptied}${log}`, `${db}${log}`);
  }

  conn.close();

  // SQLite on macOS keeps the log after the last connection closes.
  for (const file of ["", "-wal", "-shm"]) {
    rmSync(`${emptied}${file}`, { force: true });
  }
};

describe("the command a failed write prints", () => {
  let before: ReturnType<typeof threads>;
  let after: ReturnType<typeof threads>;
  let left: readonly string[];
  let said: string;

  beforeAll(async () => {
    const f = makeFixture();
    const dir = path.join(f.dir, "o'brien $HOME 100%");
    const db = path.join(dir, "statev2.sqlite");
    mkdirSync(dir);
    renameSync(f.db, db);
    const refuses = new Database(db, { strict: true });
    refuses.run(
      "CREATE TRIGGER refuses BEFORE UPDATE ON orchestration_v2_projection_threads BEGIN SELECT RAISE(ABORT, 'refused by a trigger'); END"
    );
    refuses.close();
    before = threads(db);

    const r = await migrate(
      { ...f.env, T3_BACKUP_DIR: path.join(dir, "backups") },
      ...moveBeta({ ...f, db }).slice(1)
    );

    said = r.err;
    leaveLog(db);
    rmSync(db);
    const command = /restore with: (?<command>.+)/u.exec(said)?.groups?.command;
    Bun.spawnSync(["sh", "-c", command ?? "false"]);
    left = readdirSync(dir).filter((name) => name !== "backups");
    after = existsSync(db) ? threads(db) : [];
  }, 60_000);

  test("puts the database back, whatever its path holds", () => {
    expect(said).toContain("write failed: refused by a trigger");
    expect(before).not.toEqual([]);
    expect(after).toEqual(before);
  });

  test("removes the log of the database it replaces, which SQLite would play into the backup", () => {
    expect(left).toEqual(["statev2.sqlite"]);
  });
});

test("only its owner can read a backup, which holds every thread", async () => {
  const f = makeFixture();
  const r = await migrate(f.env, ...moveBeta(f).slice(1));

  const modes = readdirSync(f.backups).map(
    (name) => statSync(path.join(f.backups, name)).mode % 0o1000
  );

  expect(r.code).toBe(0);
  expect(modes).toEqual([0o600]);
});

test("two writes in the same second each keep their own backup", async () => {
  const f = makeFixture();

  const back = [
    "move-threads",
    "--db",
    f.db,
    "--to",
    BETA,
    "--from",
    ALPHA,
    "--apply",
    "--yes",
  ];

  const codes = [
    await migrate(f.env, ...moveBeta(f).slice(1)),
    await migrate(f.env, ...back),
    await migrate(f.env, ...moveBeta(f).slice(1)),
  ].map(({ code }) => code);

  expect(codes).toEqual([0, 0, 0]);
  expect(readdirSync(f.backups)).toHaveLength(3);
});
