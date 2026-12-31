import { createHash } from "node:crypto";
import {
  closeSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";

import { unless } from "@devbox/machine/safe-folder.ts";
import type { Broken } from "@devbox/machine/skills-list.ts";
import { Result } from "effect";

import { saidBy } from "./skill-says.ts";
import type { Said } from "./skill-says.ts";

/** Why nothing was read: nothing is there, or devbox may not look. */
export type Nothing = "gone" | "unread";

const GONE = ["ENOENT", "ELOOP", "ENOTDIR", "ENAMETOOLONG"];

/** What `read` gives, or why it gave nothing. */
export const attempt = <A>(read: () => A) =>
  Result.flatMap(
    Result.try({
      try: () => unless(GONE, read),
      catch: () => "unread" as const,
    }),
    Result.fromNullishOr(() => "gone" as const)
  );

const MADE_AGAIN = new Set([
  ".DS_Store",
  ".git",
  "__pycache__",
  "node_modules",
]);

const MOST_FILES = 2000;

const MOST_BYTES = 16 * 1024 * 1024;

const HEAD_BYTES = 64 * 1024;

const HASH_CHARS = 8;

const SKILL_FILE = "SKILL.md";

const FIELD = /^[\w-]+[ \t]*:/u;

interface Listed {
  readonly named: string;
  readonly size: number | null;
  readonly stamp: string;
}

const notAFile = (named: string, stamp: string) =>
  ({ named, stamp, size: null }) satisfies Listed;

const listedAt = (folder: string, named: string) => {
  const at = path.join(folder, named);

  return Result.match(
    attempt(() => statSync(at, { bigint: true })),
    {
      onFailure: (why) => notAFile(named, why),
      onSuccess: (found) => {
        const { ctimeNs, ino, mtimeNs, size } = found;

        return found.isFile()
          ? ({
              named,
              size: Number(size),
              stamp: [ino, size, mtimeNs, ctimeNs].join(" "),
            } satisfies Listed)
          : notAFile(
              named,
              Result.match(
                attempt(() => readlinkSync(at)),
                { onFailure: () => "other", onSuccess: (to) => `to ${to}` }
              )
            );
      },
    }
  );
};

const byName = (a: Dirent, b: Dirent) => (a.name < b.name ? -1 : 1);

const listOf = (folder: string) => {
  const files: Listed[] = [listedAt(folder, SKILL_FILE)];
  const left = [""];

  while (left.length > 0 && files.length < MOST_FILES) {
    const inner = left.pop() ?? "";

    const entries = attempt(() =>
      readdirSync(path.join(folder, inner), { withFileTypes: true })
    );

    if (Result.isFailure(entries)) {
      if (inner === "") {
        return Result.fail(entries.failure);
      }

      files.push(notAFile(inner, entries.failure));
    } else {
      for (const entry of entries.success.toSorted(byName)) {
        const named = path.join(inner, entry.name);

        if (MADE_AGAIN.has(entry.name) || named === SKILL_FILE) {
          continue;
        }

        if (entry.isDirectory()) {
          left.push(named);
        } else if (files.length < MOST_FILES) {
          files.push(listedAt(folder, named));
        }
      }
    }
  }

  return Result.succeed(files);
};

const startOf = (file: string) => {
  const fd = openSync(file, "r");

  try {
    const start = Buffer.alloc(HEAD_BYTES);

    return start.toString("utf-8", 0, readSync(fd, start));
  } finally {
    closeSync(fd);
  }
};

const headIn = (start: string) => {
  const [first, ...rest] = start
    .replace(/^\u{FEFF}/u, "")
    .split("\n")
    .map((line) => line.trimEnd());

  const end = rest.indexOf("---");

  const head = rest.slice(0, Math.max(0, end));

  return first === "---" && head.some((line) => FIELD.test(line)) ? head : null;
};

const headOf = (folder: string) =>
  Result.match(
    attempt(() => startOf(path.join(folder, SKILL_FILE))),
    { onFailure: () => null, onSuccess: headIn }
  );

const hashOf = (folder: string, files: readonly Listed[]) => {
  const hash = createHash("sha256");
  let left = MOST_BYTES;

  for (const { named, size, stamp } of files) {
    const read =
      size === null || size > left
        ? Result.fail(size === null ? "no file" : "too large")
        : attempt(() => readFileSync(path.join(folder, named)));

    if (Result.isFailure(read)) {
      hash.update(JSON.stringify([named, read.failure, size ?? stamp]));
    } else {
      const { success: bytes } = read;
      hash.update(JSON.stringify([named, bytes.length])).update(bytes);
      left -= bytes.length;
    }
  }

  return hash.digest("hex").slice(0, HASH_CHARS);
};

/** What one folder of a skill held when it was last read. */
export interface Held {
  /** What `stat` said of every file in it. */
  readonly stamps: string;
  /** Of the names and contents of its files. */
  readonly hash: string;
  /** Why no agent can read it, or null for a `SKILL.md` that starts with a head of fields. */
  readonly broken: Exclude<Broken, "gone"> | null;
  /** What it says it is for. */
  readonly said: Said | null;
}

/**
 * What `folder` holds, or why it cannot be read. While `stat` finds every file as it was `before`, no
 * file is opened. What Git, npm and Python make again is no part of a skill. A file past the first
 * 16 MB counts by its size, and one past the first 2,000 not at all, so no folder holds a report up.
 */
export const heldIn = (folder: string, before: Held | undefined) =>
  Result.map(listOf(folder), (files) => {
    const stamps = files
      .map(({ named, stamp }) => `${named}\0${stamp}`)
      .join("\0");

    if (before?.stamps === stamps) {
      return before;
    }

    if (files.at(0)?.size === null) {
      return { stamps, broken: "no-file", hash: "", said: null } satisfies Held;
    }

    const head = headOf(folder);

    return head === null
      ? ({ stamps, broken: "no-head", hash: "", said: null } satisfies Held)
      : ({
          stamps,
          broken: null,
          hash: hashOf(folder, files),
          said: saidBy(head),
        } satisfies Held);
  });

const isGoneAt = (file: string) =>
  Result.match(
    attempt(() => statSync(file)),
    { onFailure: (why) => why === "gone", onSuccess: () => false }
  );

/**
 * What is at `file`, a place where a skill goes, by the rules that `heldIn` reads one by. `empty` is a
 * folder with no `SKILL.md`, or with nothing in it, or a link to a folder that is gone. `unread` is a
 * `SKILL.md` that no agent can read, though somebody may have written it. `other` is what no skill
 * is, or what devbox may not look at.
 */
export const standingAt = (file: string) => {
  const found = attempt(() => lstatSync(file));

  if (Result.isFailure(found)) {
    return found.failure === "gone" ? "nothing" : "other";
  }

  if (found.success.isSymbolicLink() && isGoneAt(file)) {
    return "empty";
  }

  if (Result.isFailure(attempt(() => readdirSync(file)))) {
    return "other";
  }

  return Result.match(
    attempt(() => statSync(path.join(file, SKILL_FILE))),
    {
      onFailure: (why) => (why === "gone" ? "empty" : "other"),
      onSuccess: (text) => {
        if (!text.isFile()) {
          return "other";
        }

        if (text.size === 0) {
          return "empty";
        }

        return headOf(file) === null ? "unread" : "skill";
      },
    }
  );
};

/** A name in a folder of skills, and the folder it ends at, or why there is none. */
export interface Entry {
  readonly name: string;
  readonly isLink: boolean;
  readonly ends: Result.Result<string, Nothing>;
}

const FROM_CLAUDE_AI = "synced";

const isOwnOfClaude = (dir: string, name: string) =>
  name === FROM_CLAUDE_AI &&
  Result.match(
    attempt(() => statSync(path.join(dir, name, SKILL_FILE))),
    { onFailure: (why) => why === "gone", onSuccess: () => false }
  );

const mayBeFolder = ({ ends }: Entry) =>
  Result.getOrElse(
    Result.flatMap(ends, (end) => attempt(() => statSync(end).isDirectory())),
    () => true
  );

/**
 * What stands in `dir`, a folder of skills, but for what is no skill: hidden names, files, and
 * `synced`, the folder in which Claude Code keeps what an account has on claude.ai.
 */
export const entriesIn = (dir: string) =>
  Result.map(
    attempt(() => readdirSync(dir, { withFileTypes: true })),
    (found) =>
      found
        .filter(
          ({ name }) =>
            !(
              name.startsWith(".") ||
              MADE_AGAIN.has(name) ||
              isOwnOfClaude(dir, name)
            )
        )
        .map(
          (entry) =>
            ({
              name: entry.name,
              isLink: entry.isSymbolicLink(),
              ends: attempt(() => realpathSync(path.join(dir, entry.name))),
            }) satisfies Entry
        )
        .filter(mayBeFolder)
  );
