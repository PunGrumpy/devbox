import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Proc } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { packagesOf } from "./bun-cache.ts";
import { isRunning, itemOf } from "./caches.ts";
import type { Cache, Found } from "./caches.ts";
import { itself } from "./folder.ts";
import { repoName } from "./git.ts";
import { holds } from "./held.ts";
import type { Held } from "./held.ts";
import { judge } from "./judge.ts";
import type { Shown } from "./kept.ts";
import { askRemote } from "./landed.ts";
import type { Line, Stay } from "./list.ts";
import { countIn } from "./repos.ts";
import type { Tree } from "./repos.ts";
import { threadsAt } from "./threads.ts";
import type { T3Here } from "./threads.ts";
import type { Item } from "./walk.ts";

/** Something that can go, before its size is known. */
export type Candidate = Omit<Line, "alone" | "back" | "line"> & {
  readonly item: Item | null;
};

/** What a worktree or a cache came to. */
export interface Sorted {
  readonly goes: readonly Candidate[];
  readonly stays: readonly Shown[];
}

const going = (candidate: Candidate) =>
  ({ goes: [candidate], stays: [] }) satisfies Sorted;

const staying = (stay: Omit<Stay, "size">, item: Item | null = null) =>
  ({
    goes: [],
    stays: [{ item, stay: { ...stay, size: null } }],
  }) satisfies Sorted;

const nameOf = ({ branch, path: dir }: Tree) => branch ?? path.basename(dir);

const goingTree = (
  tree: Tree & { readonly gitdir: string },
  merged: Line["merged"],
  t3: readonly T3Here[]
) => {
  const here = t3.flatMap(({ threads }) => threadsAt(threads ?? [], tree.path));
  const { branch, common, gitdir, head } = tree;

  return going({
    merged,
    kind: "worktrees",
    name: nameOf(tree),
    repo: repoName(common),
    pull: here.find(({ pull }) => pull !== null)?.pull ?? null,
    thread: here.find(({ title }) => title !== null)?.title ?? null,
    target: {
      branch,
      common,
      gitdir,
      head,
      is: "worktree",
      inode: itself(tree.path)?.ino ?? 0,
      path: tree.path,
    },
    item: { dirs: [tree.path], how: "whole" },
  });
};

const AT_ONCE = 8;

/** Judges the linked worktrees of a repo, or keeps them all where Git could not list them. */
export const sortedRepo = (
  common: string,
  trees: readonly Tree[] | null,
  { held, t3 }: { readonly held: Held | null; readonly t3: readonly T3Here[] }
) =>
  Effect.gen(function* () {
    const repo = repoName(common);
    const stay = { repo, kind: "worktrees" } as const;

    if (trees === null) {
      const count = countIn(common);

      return count === 0
        ? []
        : [staying({ ...stay, count, name: repo, why: ["unsure"] })];
    }

    if (trees.length === 0) {
      return [];
    }

    const remote = yield* askRemote(common);

    return yield* Effect.forEach(
      trees,
      (tree) =>
        Effect.map(judge(tree, { held, remote, t3 }), ({ merged, why }) =>
          why.size === 0 && tree.gitdir !== null
            ? goingTree({ ...tree, gitdir: tree.gitdir }, merged, t3)
            : staying({ ...stay, count: 1, name: nameOf(tree), why: [...why] })
        ),
      { concurrency: AT_ONCE }
    );
  }).pipe(Effect.scoped);

const goingCache = (kind: Cache, target: Line["target"], item: Item | null) =>
  going({
    item,
    kind,
    target,
    name: kind,
    repo: null,
    merged: null,
    pull: null,
    thread: null,
  });

const inBun = (dir: string, uid: number) => {
  const packages = packagesOf(dir, uid);
  const stay = { kind: "bun", name: "bun", repo: null } as const;

  const itemFor = (names: readonly string[], how: Item["how"]) =>
    ({ how, dirs: names.map((name) => path.join(dir, name)) }) satisfies Item;

  if (packages === null) {
    return [staying({ ...stay, count: 1, why: ["unsure"] })];
  }

  const { free, needed } = packages;

  return [
    ...(free.length === 0
      ? []
      : [
          goingCache(
            "bun",
            { dir, is: "packages", names: free },
            itemFor(free, "whole")
          ),
        ]),
    ...(needed.length === 0
      ? []
      : [
          staying(
            { ...stay, count: needed.length, why: ["needed"] },
            itemFor(needed, "size")
          ),
        ]),
  ];
};

/** Why a cache stays whole, or null: its owner runs, a process has it open, or nobody can tell. */
export const cacheKept = (
  { cache, dir }: Found,
  held: Held | null,
  processes: readonly Proc[]
) => {
  if (dir === null || held === null || processes.length === 0) {
    return "unsure" as const;
  }

  return isRunning(cache, processes) || holds(held, dir)
    ? ("in-use" as const)
    : null;
};

/** Says of a cache what can go from it, if its owner is not at work. */
export const sortedCache = (found: Found, held: Held | null) =>
  Effect.gen(function* () {
    const { processes, uid } = yield* Host;
    const { cache, dir } = found;
    const why = cacheKept(found, held, yield* processes);

    if (why !== null || dir === null) {
      return [
        staying({
          kind: cache,
          name: cache,
          repo: null,
          count: 1,
          why: [why ?? "unsure"],
        }),
      ];
    }

    return cache === "bun"
      ? inBun(dir, uid)
      : [goingCache(cache, { dir, is: "cache" }, itemOf(cache, dir))];
  });
