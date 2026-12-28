import path from "node:path";

import { Effect, FileSystem, Schema } from "effect";

export const AbsolutePath = Schema.String.pipe(
  Schema.check(
    Schema.makeFilter(
      (value: string) => path.isAbsolute(value) && path.resolve(value) === value
    )
  ),
  Schema.brand("AbsolutePath")
);

export type AbsolutePath = typeof AbsolutePath.Type;

export const absolutePath = (target: string, from = process.cwd()) =>
  AbsolutePath.make(path.resolve(from, target));

/** `dir` with a `~` it starts with read as `home`. */
export const expandHome = (dir: string, home: string) => {
  if (dir === "~") {
    return home;
  }

  return dir.startsWith("~/") ? path.join(home, dir.slice(2)) : dir;
};

/** Whether a file is there. One that cannot be looked at counts as absent. */
export const exists = (file: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.exists(file).pipe(Effect.orElseSucceed(() => false))
  );

/** Whether `candidate` is `root` or inside it. SQLite's LIKE ignores ASCII case, so this match runs here instead of in SQL. */
export const isUnderRoot = (candidate: string, root: AbsolutePath) =>
  candidate === root || candidate.startsWith(root === "/" ? root : `${root}/`);

export const rebase = (file: string, from: AbsolutePath, to: AbsolutePath) =>
  to + file.slice(from.length);

const LONGEST_SLUG = 200;

const hashOf = (text: string) => {
  const units = Buffer.from(text, "utf16le");
  let hash = 0;

  for (let at = 0; at < units.length; at += 2) {
    hash = Math.imul(hash, 31) + units.readUInt16LE(at);
  }

  return Math.abs(Math.imul(hash, 1)).toString(36);
};

/**
 * The folder name Claude Code gives a project in `projects/<slug>`: the resolved cwd with every
 * non-alphanumeric UTF-16 code unit turned into `-`. It cuts a name past 200 characters there and
 * ends it with a hash of the whole path.
 */
export const slugOf = (cwd: AbsolutePath) => {
  const slug = cwd.replaceAll(/[^A-Za-z0-9]/gu, (char) =>
    "-".repeat(char.length)
  );

  return slug.length > LONGEST_SLUG
    ? `${slug.slice(0, LONGEST_SLUG)}-${hashOf(cwd)}`
    : slug;
};
