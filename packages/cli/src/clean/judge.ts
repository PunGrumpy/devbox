import { statSync } from "node:fs";
import path from "node:path";

import { MERGED } from "@devbox/machine/storage.ts";
import type { Merged, Reason } from "@devbox/machine/storage.ts";
import { Clock, Effect } from "effect";

import { contentsOf } from "./contents.ts";
import { isIn, itself, orNull, realOf, textOf } from "./folder.ts";
import { hasMount, holds } from "./held.ts";
import type { Held } from "./held.ts";
import { isAlone, landedIn } from "./landed.ts";
import type { Asked } from "./landed.ts";
import type { Tree } from "./repos.ts";
import { threadsAt } from "./threads.ts";
import type { T3Here } from "./threads.ts";

const QUIET_MS = 24 * 60 * 60 * 1000;

/** What a worktree is judged by, besides itself. */
export interface Known {
  readonly remote: Asked;
  readonly held: Held | null;
  readonly t3: readonly T3Here[];
}

export interface Verdict {
  readonly why: ReadonlySet<Reason>;
  readonly merged: Merged | null;
}

type Whole = Tree & { readonly gitdir: string };

const UNFINISHED = [
  "rebase-merge",
  "rebase-apply",
  "MERGE_HEAD",
  "CHERRY_PICK_HEAD",
  "REVERT_HEAD",
  "BISECT_LOG",
  "sequencer",
  "index.lock",
  "HEAD.lock",
];

const isThere = (file: string) => itself(file) !== null;

const isWhole = (tree: Tree): tree is Whole =>
  tree.gitdir !== null && isThere(tree.gitdir);

const placeOf = (tree: Whole) => {
  const folder = itself(tree.path);
  const named = textOf(path.join(tree.gitdir, "gitdir"))?.trim() ?? "";
  const why = new Set<Reason>();

  if (
    folder?.isDirectory() !== true ||
    realOf(tree.path) !== tree.path ||
    path.resolve(tree.gitdir, named) !== path.join(tree.path, ".git") ||
    path.dirname(realOf(tree.gitdir)) !== path.join(tree.common, "worktrees")
  ) {
    why.add("misplaced");
  }

  return why;
};

const lastUsed = (gitdir: string) =>
  Math.max(
    ...["index", "HEAD", path.join("logs", "HEAD")].map(
      (file) => orNull(() => statSync(path.join(gitdir, file)).mtimeMs) ?? 0
    )
  );

const heldBy = ({ held, t3 }: Known, dir: string) => {
  const why = new Set<Reason>();

  if (held === null) {
    why.add("unsure");
  } else {
    if (hasMount(held, dir)) {
      why.add("mounted");
    }

    if (holds(held, dir)) {
      why.add("in-use");
    }
  }

  for (const { orphans, threads } of t3) {
    if (threads === null || (orphans !== null && isIn(dir, orphans))) {
      why.add("unsure");
    } else if (threadsAt(threads, dir).some(({ isOpen }) => isOpen)) {
      why.add("thread-open");
    }
  }

  return why;
};

const isMerged = (word: string): word is Merged =>
  MERGED.some((each) => each === word);

const workOf = ({ gitdir, head }: Whole, { base, why }: Asked) =>
  Effect.gen(function* () {
    if (base === null) {
      return { merged: null, why: [why] };
    }

    const landed = yield* landedIn(base, head);
    const alone = yield* isAlone(base, gitdir, head);

    return {
      merged: isMerged(landed) ? landed : null,
      why: [
        ...(isMerged(landed) ? [] : [landed]),
        ...(alone === null ? ["unsure" as const] : []),
        ...(alone === true ? ["unbranched" as const] : []),
      ],
    };
  });

/**
 * Judges a linked worktree by the ten rules of docs/clean.md. It is finished only when it gives no
 * reason to stay, and each thing that cannot be told is a reason. It changes nothing.
 */
export const judge = (tree: Tree, known: Known) =>
  Effect.gen(function* () {
    if (!isWhole(tree)) {
      return { why: new Set(["gone"]), merged: null } satisfies Verdict;
    }

    const now = yield* Clock.currentTimeMillis;
    const why = placeOf(tree);

    if (tree.isLocked) {
      why.add("locked");
    }

    if (UNFINISHED.some((file) => isThere(path.join(tree.gitdir, file)))) {
      why.add("mid-merge");
    }

    if (now - lastUsed(tree.gitdir) < QUIET_MS) {
      why.add("recent");
    }

    const contents = yield* contentsOf(tree, tree.path);
    const work = yield* workOf(tree, known.remote);

    for (const each of [
      ...contents,
      ...work.why,
      ...heldBy(known, tree.path),
    ]) {
      why.add(each);
    }

    return {
      why,
      merged: why.size === 0 ? work.merged : null,
    } satisfies Verdict;
  });
