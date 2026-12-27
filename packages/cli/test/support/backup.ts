import { Database } from "bun:sqlite";
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Ran } from "@devbox/machine/host.ts";

import { ok } from "./host.ts";
import type { FakeMachine } from "./host.ts";

const fail = (code: number, stderr: string) =>
  ({ code, stderr, stdout: "" }) satisfies Ran;

export const makeSqlite = (file: string, rows: number, wal = false) => {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);

  if (wal) {
    db.run("pragma journal_mode = wal");
  }

  db.run("create table if not exists t (n integer)");

  for (let i = 0; i < rows; i += 1) {
    db.run("insert into t values (?)", [i]);
  }

  db.close();
};

export const write = (file: string, content: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};

export const sourcesFile = (home: string, text: string) => {
  write(path.join(home, ".config/devbox/backup/sources"), text);
};

export const envFile = (home: string, text: string) => {
  write(path.join(home, ".config/devbox/backup/env"), text);
};

interface Kept {
  readonly id: string;
  /** The folder it is of. */
  readonly stage: string;
  readonly tag: string;
  readonly time: string;
  readonly original?: string;
}

export interface FakeRepo {
  exists: boolean;
  failCheck: boolean;
  /** The folder the latest snapshot is of, among those filed under a tag of their own. */
  stage?: string;
  /** Whether it takes no new tag, which restic does not fail for. */
  keepsTags: boolean;
  /** What the daemon keeps there. */
  kept: Kept[];
}

const copyInto = (source: string | undefined, dest: string) => {
  if (source === undefined) {
    return fail(1, "fake sqlite3: no database to copy");
  }

  mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(source, dest);

  return ok();
};

const sqlite3 = (args: readonly string[]) => {
  const dot = args.at(-1) ?? "";
  const backup = /^\.backup "(?<dest>.*)"$/u.exec(dot)?.groups?.dest;

  if (backup !== undefined) {
    return copyInto(
      args.at(-2),
      backup.replaceAll(/\\(?<escaped>["\\])/gu, "$<escaped>")
    );
  }

  const vacuum = /^vacuum into '(?<dest>.*)'$/u.exec(dot)?.groups?.dest;

  if (vacuum !== undefined) {
    return copyInto(args.at(-2), vacuum.replaceAll("''", "'"));
  }

  return ok("ok\n");
};

const restore = (repo: FakeRepo, args: readonly string[]) => {
  if (repo.stage === undefined) {
    return fail(1, "Fatal: no matching ID found for prefix latest\n");
  }

  const target = args[args.indexOf("--target") + 1];

  if (target === undefined) {
    return fail(1, "Fatal: restore needs --target\n");
  }

  if (existsSync(repo.stage)) {
    cpSync(repo.stage, path.join(target, repo.stage), { recursive: true });
  }

  return ok();
};

const tagIn = (args: readonly string[]) =>
  args[args.indexOf("--tag") + 1] ?? "";

const kept = (repo: FakeRepo, args: readonly string[]) => {
  const stage = args.at(-1) ?? "";
  const tag = tagIn(args);
  const made = Number.parseInt(repo.kept.at(-1)?.id ?? "0", 16) + 1;
  const id = made.toString(16).padStart(8, "0");

  if (!tag.endsWith(".partial")) {
    repo.stage = stage;
  }

  repo.kept.push({
    id,
    stage,
    tag,
    time: new Date(made).toISOString(),
  });

  return ok(`snapshot ${id} saved\n`);
};

const retagged = (repo: FakeRepo, args: readonly string[]) => {
  const at = repo.kept.findIndex(({ id }) => id === args.at(-1));
  const found = repo.kept[at];

  if (found === undefined || repo.keepsTags) {
    return ok("no snapshots were modified\n");
  }

  const tag = args[args.indexOf("--set") + 1] ?? "";
  repo.kept[at] = { ...found, tag, original: found.id };
  repo.stage = found.stage;

  return ok("modified 1 snapshots\n");
};

const restic = (repo: FakeRepo, args: readonly string[]) => {
  if (args[0] === "cat") {
    return repo.exists
      ? ok()
      : fail(
          10,
          "Fatal: repository does not exist\nIs there a repository at the following location?\n"
        );
  }

  if (args[0] === "init") {
    repo.exists = true;

    return ok();
  }

  if (args[0] === "snapshots") {
    const own = repo.kept.filter(({ tag }) => tag === tagIn(args));

    return ok(
      JSON.stringify(
        own.map(({ id, original, tag, time }) => ({
          id,
          original,
          time,
          short_id: id,
          tags: [tag],
        }))
      )
    );
  }

  if (args[0] === "backup") {
    return kept(repo, args);
  }

  if (args[0] === "tag") {
    return retagged(repo, args);
  }

  if (args[0] === "forget" && !args.includes("--tag")) {
    repo.kept = repo.kept.filter(({ id }) => !args.includes(id));

    return ok();
  }

  if (args[0] === "restore") {
    return restore(repo, args);
  }

  return ok();
};

export const withBackupTools = (m: FakeMachine, given?: FakeRepo) => {
  const repo = given ?? {
    exists: false,
    failCheck: false,
    keepsTags: false,
    kept: [],
  };

  m.binaries.add("restic");
  m.binaries.add("sqlite3");
  m.respond = (argv) => {
    const [cmd, ...args] = argv;

    if (cmd === "sqlite3") {
      return sqlite3(args);
    }

    if (cmd === "restic") {
      return restic(repo, args);
    }
  };

  return repo;
};
