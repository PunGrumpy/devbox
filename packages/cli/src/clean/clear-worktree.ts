import { closeSync, fstatSync, openSync, rmSync, writeSync } from "node:fs";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Reason } from "@devbox/machine/storage.ts";
import { Effect, Option } from "effect";

import { asideName } from "./bun-cache.ts";
import { contentsOf } from "./contents.ts";
import { itself, orNull, textOf } from "./folder.ts";
import { git } from "./git.ts";
import { deleteIn, openFolder, openIn, renameIn, surveyOf } from "./handles.ts";
import { heldNow, holds } from "./held.ts";
import { judge } from "./judge.ts";
import type { Asked } from "./landed.ts";
import type { Line, List, WorktreeTarget } from "./list.ts";
import type { Places } from "./places.ts";
import { againFor, isoNow, write } from "./record.ts";
import type { Step } from "./record.ts";
import { treesOf } from "./repos.ts";
import { t3In } from "./threads.ts";

const MOST_TELLING: readonly Reason[] = [
  "gone",
  "replaced",
  "misplaced",
  "not-yours",
  "mounted",
  "in-use",
  "thread-open",
  "changed",
  "own-files",
  "stashed",
  "mid-merge",
  "locked",
  "submodules",
  "unmerged",
  "unbranched",
  "no-default-branch",
  "needed",
  "recent",
];

const tellingOf = (why: ReadonlySet<Reason>) =>
  why.size === 0
    ? null
    : (MOST_TELLING.find((each) => why.has(each)) ?? "unsure");

/** Opens `dir` by handle for as long as `act` runs, or gives nothing where a link stands on the way. */
export const within = <A, E, R>(
  dir: string,
  act: (folder: number) => Effect.Effect<A, E, R>
) =>
  Effect.acquireUseRelease(
    Effect.sync(() => openFolder(dir)),
    (folder) =>
      folder === null ? Effect.succeedNone : Effect.asSome(act(folder)),
    (folder) =>
      Effect.sync(() => {
        if (folder !== null) {
          closeSync(folder);
        }
      })
  );

/** The inode of the folder `name` in an open folder, or null where there is none. */
export const inodeIn = (parent: number, name: string) => {
  const folder = openIn(parent, name);

  if (folder === null) {
    return null;
  }

  const { ino } = fstatSync(folder);
  closeSync(folder);

  return ino;
};

const troubleIn = (parent: number, name: string, uid: number) => {
  const folder = openIn(parent, name);

  if (folder === null) {
    return "unsure" as const;
  }

  const trouble = surveyOf(folder, uid);
  closeSync(folder);

  return trouble === undefined || trouble === "linked" ? "unsure" : trouble;
};

/** Whether the repo of a worktree still has it in its books, under the name it had. */
export const isKnownByGit = ({ gitdir, path: dir }: WorktreeTarget) =>
  path.resolve(gitdir, textOf(path.join(gitdir, "gitdir"))?.trim() ?? "") ===
  path.join(dir, ".git");

type Books = Pick<WorktreeTarget, "gitdir">;

const HELD = "devbox clean has its folder elsewhere for a moment";

const lockIn = ({ gitdir }: Books) => path.join(gitdir, "locked");

const dropLock = (books: Books) =>
  orNull(() => {
    rmSync(lockIn(books), { force: true });
  });

/**
 * Locks a worktree as `git worktree lock` does, and says whether it could: never where it is locked
 * already. Without that, a commit in the repo can have Git forget a worktree whose folder is away.
 */
export const lockBooks = (books: Books) => {
  const lock = orNull(() => openSync(lockIn(books), "wx"));

  if (lock === null) {
    return false;
  }

  const isWritten = orNull(() => writeSync(lock, HELD)) === HELD.length;
  closeSync(lock);

  if (!isWritten) {
    dropLock(books);
  }

  return isWritten;
};

/** Takes the lock of `lockBooks` away, and leaves one that a person has put there. */
export const unlockBooks = (books: Books) => {
  if (textOf(lockIn(books)) === HELD) {
    dropLock(books);
  }
};

const listed = (target: WorktreeTarget) =>
  Effect.map(treesOf(target.common), (trees) =>
    trees?.find((tree) => tree.path === target.path)
  );

const isAsListed = (
  target: WorktreeTarget,
  now: { readonly head: string; readonly branch: string | null } | undefined
) => now?.head === target.head && now.branch === target.branch;

const judgedAgain = (places: Places, target: WorktreeTarget, remote: Asked) =>
  Effect.gen(function* () {
    const tree = yield* listed(target);

    if (tree === undefined) {
      return itself(target.path) === null ? "gone" : "misplaced";
    }

    const { why } = yield* judge(tree, {
      remote,
      held: heldNow(places.proc),
      t3: places.t3.map(t3In),
    });

    return tellingOf(why) ?? (isAsListed(target, tree) ? null : "changed");
  });

interface Aside {
  readonly parent: number;
  readonly name: string;
  readonly aside: string;
}

const lookedAgain = (
  places: Places,
  target: WorktreeTarget,
  { aside, parent }: Aside
) =>
  Effect.gen(function* () {
    const { uid } = yield* Host;
    const at = path.join(path.dirname(target.path), aside);

    const isHeld = () => {
      const held = heldNow(places.proc);

      return held === null || holds(held, at) || holds(held, target.path);
    };

    if (inodeIn(parent, aside) !== target.inode) {
      return "replaced";
    }

    const contents = yield* contentsOf({ ...target, isLocked: false }, at);
    const trouble = tellingOf(contents) ?? troubleIn(parent, aside, uid);

    if (trouble !== null) {
      return trouble;
    }

    if (!isAsListed(target, yield* listed(target))) {
      return "changed";
    }

    return isHeld() ? "in-use" : null;
  });

const forgottenByGit = (target: WorktreeTarget) =>
  Effect.gen(function* () {
    unlockBooks(target);

    yield* git([
      `--git-dir=${target.common}`,
      "worktree",
      "remove",
      "--",
      target.path,
    ]);

    return !isKnownByGit(target);
  });

/** A clear that goes on: whose list it is, what it is called, and whom to tell how each line ended. */
export interface Clearing {
  readonly places: Places;
  readonly run: string;
  readonly list: List;
  /** Told of each line as it ends: why it stayed, or null when it went. */
  readonly hear: (line: Line, why: Reason | null) => Effect.Effect<void>;
}

/** One line on its way out, and the bytes that come back once it is gone. */
export interface Going extends Clearing {
  readonly line: Line;
  readonly back: number | null;
}

type OfALine = "at" | "kind" | "line" | "name" | "run";

type WithoutLine<S> = S extends { readonly line: number }
  ? Omit<S, OfALine>
  : never;

/** Writes a step of a line in the record, and says whether it could. */
export const writeOf = (
  { places, run }: Pick<Going, "places" | "run">,
  { kind, line, name }: Pick<Line, "kind" | "line" | "name">,
  step: WithoutLine<Step>
) =>
  Effect.flatMap(isoNow, (at) =>
    write(places, { run, at, line, kind, name, ...step })
  );

const goneFor = (
  { back, ...going }: Going,
  target: WorktreeTarget,
  { aside, name, parent }: Aside
) =>
  Effect.gen(function* () {
    const { line, places } = going;
    const why = yield* lookedAgain(places, target, { aside, name, parent });

    const mayGo =
      why === null &&
      (yield* writeOf(going, line, { step: "clearing" })) &&
      (yield* forgottenByGit(target));

    if (!mayGo) {
      const isBack = renameIn(parent, aside, name);

      if (isBack) {
        unlockBooks(target);
      } else {
        lockBooks(target);
      }

      yield* writeOf(going, line, {
        step: isBack ? "stayed" : "left",
        why: why ?? "unsure",
      });

      return why ?? "unsure";
    }

    const isGone = deleteIn(parent, aside, target.inode);

    yield* writeOf(
      going,
      line,
      isGone ? { back, step: "cleared" } : { step: "left", why: "unsure" }
    );

    return isGone ? null : "unsure";
  });

/**
 * Clears a worktree, or says why it stays. Its folder moves aside first, so nobody finds it by its name,
 * and is looked at once more there. It is locked meanwhile. Then Git forgets it, and only then is it
 * deleted, by handle. Each step is in the record before it happens, so a run that is stopped can be
 * finished or undone.
 */
export const clearWorktree = (
  going: Going,
  target: WorktreeTarget,
  remote: Asked
) =>
  Effect.gen(function* () {
    const { back, line, places } = going;

    const stay = (why: Reason) =>
      Effect.as(writeOf(going, line, { why, step: "stayed" }), why);

    const again = yield* judgedAgain(places, target, remote);

    if (again !== null) {
      return yield* stay(again);
    }

    const name = path.basename(target.path);

    const cleared = yield* within(path.dirname(target.path), (parent) =>
      Effect.gen(function* () {
        const aside = asideName();

        if (inodeIn(parent, name) !== target.inode) {
          return yield* stay("replaced");
        }

        const isWritten = yield* writeOf(going, line, {
          target,
          aside,
          back,
          step: "moving",
          again: againFor(target),
        });

        if (!isWritten) {
          return yield* stay("unsure");
        }

        if (!lockBooks(target)) {
          return yield* stay(
            itself(lockIn(target)) === null ? "unsure" : "locked"
          );
        }

        if (!renameIn(parent, name, aside)) {
          unlockBooks(target);

          return yield* stay("unsure");
        }

        return yield* goneFor(going, target, { aside, name, parent });
      })
    );

    return Option.isSome(cleared) ? cleared.value : yield* stay("misplaced");
  }).pipe(Effect.uninterruptible);
