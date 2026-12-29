import { readdirSync } from "node:fs";
import path from "node:path";

import { Effect } from "effect";

import { orNull, textOf } from "./folder.ts";
import { commonOf, git, gitdirOf } from "./git.ts";

/** A linked worktree as its repo lists it. `gitdir` is the folder of the repo that its own `.git` names. */
export interface Tree {
  readonly path: string;
  readonly common: string;
  readonly gitdir: string | null;
  readonly head: string;
  readonly branch: string | null;
  readonly isLocked: boolean;
}

const DEEP = 3;

const foldersIn = (dir: string) =>
  (orNull(() => readdirSync(dir, { withFileTypes: true })) ?? []).flatMap(
    (entry) => (entry.isDirectory() ? [path.join(dir, entry.name)] : [])
  );

const worthALook = (dir: string) =>
  !path.basename(dir).startsWith(".") && path.basename(dir) !== "node_modules";

const reposUnder: (dir: string, deep: number) => readonly string[] = (
  dir,
  deep
) =>
  foldersIn(dir)
    .filter(worthALook)
    .flatMap((inner) => {
      const common = commonOf(inner);

      if (common !== null) {
        return [common];
      }

      return deep > 1 ? reposUnder(inner, deep - 1) : [];
    });

/**
 * The repos devbox knows of: the ones a few folders below home, those of T3 Code's projects, and
 * those of the worktrees T3 Code made. Each is the folder its worktrees share.
 */
export const reposHere = (
  home: string,
  projects: readonly string[],
  worktrees: readonly string[]
) => {
  const made = worktrees.flatMap(foldersIn).flatMap(foldersIn);

  return [
    ...new Set([
      ...reposUnder(home, DEEP),
      ...[...projects, ...made].flatMap((dir) => commonOf(dir) ?? []),
    ]),
  ].toSorted();
};

const fieldsOf = (block: string) =>
  new Map(
    block.split("\n").map((line) => {
      const [name = ""] = line.split(" ", 1);

      return [name, line.slice(name.length + 1)];
    })
  );

const BRANCH = "refs/heads/";

/** The linked worktrees of a repo, as Git lists them, or null where it cannot. */
export const treesOf = (common: string) =>
  Effect.map(
    git([`--git-dir=${common}`, "worktree", "list", "--porcelain"]),
    ({ code, stdout }) =>
      code === 0
        ? stdout
            .split("\n\n")
            .slice(1)
            .map(fieldsOf)
            .flatMap((fields) => {
              const dir = fields.get("worktree");

              return dir === undefined
                ? []
                : [
                    {
                      common,
                      path: dir,
                      gitdir: gitdirOf(dir),
                      head: fields.get("HEAD") ?? "",
                      branch: fields.get("branch")?.replace(BRANCH, "") ?? null,
                      isLocked: fields.has("locked"),
                    } satisfies Tree,
                  ];
            })
        : null
  );

/** How many linked worktrees a repo has by its own folder, for one Git cannot list. */
export const countIn = (common: string) =>
  foldersIn(path.join(common, "worktrees")).filter(
    (dir) => textOf(path.join(dir, "gitdir")) !== null
  ).length;
