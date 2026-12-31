import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { Effect, Result } from "effect";

import { inBox } from "./repo-skills.ts";
import { attempt } from "./skill-folders.ts";

const MADE_AGAIN = new Set([".DS_Store", "__pycache__", "node_modules"]);

const RUNS = 0o100;

const filesIn: (folder: string, inner?: string) => readonly string[] = (
  folder,
  inner = ""
) =>
  readdirSync(path.join(folder, inner), { withFileTypes: true }).flatMap(
    (entry) => {
      const named = path.join(inner, entry.name);

      if (MADE_AGAIN.has(entry.name)) {
        return [];
      }

      if (entry.isDirectory()) {
        return filesIn(folder, named);
      }

      if (!entry.isFile() || named.includes("\n")) {
        throw new Error("npx skills writes no such file");
      }

      return [named];
    }
  );

const listHash = (folder: string, files: readonly string[]) => {
  const hash = createHash("sha256");

  const inOrder = files.toSorted((a, b) =>
    Buffer.compare(Buffer.from(a), Buffer.from(b))
  );

  for (const named of inOrder) {
    const bytes = readFileSync(path.join(folder, named));
    hash.update(`${named}\0${bytes.length}\0`).update(bytes);
  }

  return hash.digest("hex");
};

const modeOf = (file: string) =>
  Math.floor(lstatSync(file).mode / RUNS) % 2 === 1 ? "100755" : "100644";

const gitTree = (folder: string, files: readonly string[]) =>
  inBox((box) =>
    Effect.gen(function* () {
      const host = yield* Host;

      const git = (args: readonly string[], stdin?: string) =>
        Effect.map(
          host.run(["git", ...args], {
            cwd: folder,
            env: {
              GIT_CONFIG_GLOBAL: "/dev/null",
              GIT_CONFIG_NOSYSTEM: "1",
              GIT_DIR: box,
              GIT_INDEX_FILE: path.join(box, "index"),
            },
            stdin,
          }),
          ({ code, stdout }) => (code === 0 ? stdout.trim() : null)
        );

      yield* git(["init", "--quiet", "--bare", "--object-format=sha1", box]);

      const hashes = (yield* git(
        ["hash-object", "--no-filters", "--stdin-paths"],
        `${files.join("\n")}\n`
      ))?.split("\n");

      if (hashes?.length !== files.length) {
        return null;
      }

      const entries = files.map(
        (named, at) =>
          `${modeOf(path.join(folder, named))} ${hashes[at]}\t${named}\0`
      );

      yield* git(["update-index", "-z", "--index-info"], entries.join(""));

      return yield* git(["write-tree", "--missing-ok"]);
    })
  );

const GIT_TREE = /^[0-9a-f]{40}$/u;

/**
 * Whether `folder` holds what `npx skills` put there and nothing more. `text` is the hash its lock keeps
 * of a skill: that of the folder's tree in Git, or, where GitHub did not say it, one over the names and
 * contents of its files. What macOS, Python and npm make again beside them does not count. A Git folder
 * does, since it may hold work. A folder with no file has nothing to lose. With another kind of hash, a
 * link inside or a file that cannot be read, the answer is no. It is no as well for a skill whose repo
 * has a `metadata.json` in it: the hash in the lock counts that file, and `npx skills` does not copy it.
 */
export const isAsAdded = (folder: string, text: string | null) =>
  Effect.gen(function* () {
    const files = attempt(() => filesIn(folder));

    if (Result.isFailure(files)) {
      return false;
    }

    if (files.success.length === 0) {
      return true;
    }

    if (text !== null && GIT_TREE.test(text)) {
      return (yield* gitTree(folder, files.success)) === text;
    }

    return Result.match(
      attempt(() => listHash(folder, files.success)),
      { onFailure: () => false, onSuccess: (hash) => hash === text }
    );
  }).pipe(Effect.catchDefect(() => Effect.succeed(false)));
