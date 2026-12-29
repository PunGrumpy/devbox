import { createHash } from "node:crypto";
import {
  closeSync,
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

/** Why nothing was read: nothing is there, or devbox may not look. */
type Nothing = "gone" | "unread";

const GONE = ["ENOENT", "ELOOP", "ENOTDIR", "ENAMETOOLONG"];

/** What `read` gives, or why it gave nothing. */
export const attempt = <A>(read: () => A) => {
  try {
    const got = unless(GONE, read);

    return got === null ? ("gone" satisfies Nothing) : { got };
  } catch {
    return "unread" satisfies Nothing;
  }
};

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
  /** Null for what is no file. */
  readonly size: number | null;
  /** Another one whenever what is there changed. */
  readonly stamp: string;
}

const listedAt = (folder: string, named: string) => {
  const at = path.join(folder, named);
  const found = attempt(() => statSync(at, { bigint: true }));

  if (typeof found === "string") {
    return { named, size: null, stamp: found } satisfies Listed;
  }

  const { ctimeNs, ino, mtimeNs, size } = found.got;

  if (found.got.isFile()) {
    return {
      named,
      size: Number(size),
      stamp: [ino, size, mtimeNs, ctimeNs].join(" "),
    } satisfies Listed;
  }

  const link = attempt(() => readlinkSync(at));

  return {
    named,
    size: null,
    stamp: typeof link === "string" ? "other" : `to ${link.got}`,
  } satisfies Listed;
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

    if (typeof entries === "string") {
      if (inner === "") {
        return entries;
      }

      files.push({ named: inner, size: null, stamp: entries });
    } else {
      for (const entry of entries.got.toSorted(byName)) {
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

  return files;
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

const hasHead = (folder: string) => {
  const start = attempt(() => startOf(path.join(folder, SKILL_FILE)));

  if (typeof start === "string") {
    return false;
  }

  const [first, ...rest] = start.got
    .replace(/^\u{FEFF}/u, "")
    .split("\n")
    .map((line) => line.trimEnd());

  const end = rest.indexOf("---");

  return (
    first === "---" &&
    rest.slice(0, Math.max(0, end)).some((line) => FIELD.test(line))
  );
};

const hashOf = (folder: string, files: readonly Listed[]) => {
  const hash = createHash("sha256");
  let left = MOST_BYTES;

  for (const { named, size, stamp } of files) {
    const read =
      size === null || size > left
        ? null
        : attempt(() => readFileSync(path.join(folder, named)));

    if (read === null || typeof read === "string") {
      hash.update(JSON.stringify([named, read, size ?? stamp]));
    } else {
      hash.update(JSON.stringify([named, read.got.length])).update(read.got);
      left -= read.got.length;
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
  /** Whether an agent can read it: it has a `SKILL.md` that starts with a head of fields. */
  readonly isSkill: boolean;
}

/**
 * What `folder` holds, or why it cannot be read. While `stat` finds every file as it was `before`, no
 * file is opened. What Git, npm and Python make again is no part of a skill. A file past the first
 * 16 MB counts by its size, and one past the first 2,000 not at all, so no folder holds a report up.
 */
export const heldIn = (folder: string, before: Held | undefined) => {
  const files = listOf(folder);

  if (typeof files === "string") {
    return files;
  }

  const stamps = files.map(({ named, stamp }) => `${named}\0${stamp}`).join();

  if (before?.stamps === stamps) {
    return before;
  }

  const isSkill = files.at(0)?.size !== null && hasHead(folder);

  return {
    stamps,
    isSkill,
    hash: isSkill ? hashOf(folder, files) : "",
  } satisfies Held;
};

/** A name in a folder of skills, and the folder it ends at, or why there is none. */
export interface Entry {
  readonly name: string;
  readonly ends: { readonly got: string } | Nothing;
}

/** Where Claude Code keeps the skills an account has on claude.ai, each in a folder below this one. */
const FROM_CLAUDE_AI = "synced";

const isOwnOfClaude = (dir: string, name: string) =>
  name === FROM_CLAUDE_AI &&
  attempt(() => statSync(path.join(dir, name, SKILL_FILE))) === "gone";

const mayBeFolder = ({ ends }: Entry) => {
  const isFolder =
    typeof ends === "string"
      ? ends
      : attempt(() => statSync(ends.got).isDirectory());

  return typeof isFolder === "string" || isFolder.got;
};

/**
 * What stands in `dir`, a folder of skills, but for what is no skill: hidden names, files, and the
 * folder in which Claude Code keeps what comes from claude.ai.
 */
export const entriesIn = (dir: string) => {
  const found = attempt(() => readdirSync(dir, { withFileTypes: true }));

  if (typeof found === "string") {
    return found;
  }

  return found.got
    .filter(
      ({ name }) =>
        !(
          name.startsWith(".") ||
          MADE_AGAIN.has(name) ||
          isOwnOfClaude(dir, name)
        )
    )
    .map(
      ({ name }) =>
        ({
          name,
          ends: attempt(() => realpathSync(path.join(dir, name))),
        }) satisfies Entry
    )
    .filter(mayBeFolder);
};
