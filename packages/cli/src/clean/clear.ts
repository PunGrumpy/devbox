import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Reason } from "@devbox/machine/storage.ts";
import { Clock, Effect, Option, Result, Schema } from "effect";

import { asideName, clearPackages, dropAside } from "./bun-cache.ts";
import { clearByOwner, findCache } from "./caches.ts";
import {
  clearWorktree,
  inodeIn,
  isKnownByGit,
  unlockBooks,
  within,
  writeOf,
} from "./clear-worktree.ts";
import type { Clearing, Going } from "./clear-worktree.ts";
import { deleteIn, renameIn } from "./handles.ts";
import { heldNow, holds } from "./held.ts";
import { askRemote } from "./landed.ts";
import { freedBy, linesAsked, summaryOf, withBacks } from "./list.ts";
import type { Line, List, Target, WorktreeTarget } from "./list.ts";
import { alone, look, save, savedList, savedSummary } from "./look.ts";
import type { Places } from "./places.ts";
import { endOf, isoNow, stepsIn, tidy, unfinishedIn, write } from "./record.ts";
import type { Ended } from "./record.ts";
import { cacheKept } from "./sort.ts";

type CacheTarget = Exclude<Target, WorktreeTarget>;

interface Outcome {
  readonly why: Reason | null;
  readonly back: number | null;
}

const stay = (going: Going, why: Reason) =>
  Effect.as(writeOf(going, going.line, { why, step: "stayed" }), {
    why,
    back: null,
  } satisfies Outcome);

const clearPackagesOf = (
  going: Going,
  target: Extract<Target, { readonly is: "packages" }>
) =>
  Effect.gen(function* () {
    const { uid } = yield* Host;
    const { line } = going;
    const { dir, names } = target;
    const aside = asideName();

    yield* writeOf(going, line, {
      aside,
      target,
      again: null,
      back: going.back,
      step: "moving",
    });

    const went = clearPackages(dir, { aside, names, uid });

    if (went === 0) {
      return yield* stay(going, "needed");
    }

    const back = went === names.length ? going.back : null;
    yield* writeOf(going, line, { back, step: "cleared" });

    return { back, why: null } satisfies Outcome;
  });

const clearCache = (going: Going, target: CacheTarget) =>
  Effect.gen(function* () {
    const { back, line, places } = going;
    const host = yield* Host;
    const cache = line.kind;

    if (cache === "worktrees") {
      return yield* stay(going, "unsure");
    }

    const [found] = yield* findCache(cache, places);

    if (found === undefined) {
      return yield* stay(going, "gone");
    }

    const kept =
      cacheKept(found, heldNow(places.proc), yield* host.processes) ??
      (found.dir === target.dir ? null : "replaced");

    if (kept !== null) {
      return yield* stay(going, kept);
    }

    if (target.is === "packages") {
      return yield* clearPackagesOf(going, target);
    }

    yield* writeOf(going, line, { step: "clearing" });

    if (!(yield* clearByOwner(cache, target.dir, places))) {
      return yield* stay(going, "unsure");
    }

    yield* writeOf(going, line, { back, step: "cleared" });

    return { back, why: null } satisfies Outcome;
  });

type Unfinished = ReturnType<typeof unfinishedIn>[number];

const mendedWorktree = (
  places: Places,
  { isClearing, moving }: Unfinished,
  target: WorktreeTarget
) =>
  Effect.map(
    within(path.dirname(target.path), (parent) =>
      Effect.sync(() => {
        const aside = moving.aside ?? "";
        const name = path.basename(target.path);

        if (inodeIn(parent, aside) !== target.inode) {
          return inodeIn(parent, name) === target.inode || !isClearing
            ? "stayed"
            : "cleared";
        }

        if (isClearing && !isKnownByGit(target)) {
          const held = heldNow(places.proc);

          if (
            held === null ||
            holds(held, path.join(path.dirname(target.path), aside))
          ) {
            return "left";
          }

          return deleteIn(parent, aside, target.inode) ? "cleared" : "left";
        }

        return renameIn(parent, aside, name) ? "stayed" : "left";
      })
    ),
    (now) => {
      const became = Option.getOrElse(now, () => "left" as const);

      if (became === "stayed") {
        unlockBooks(target);
      }

      return became;
    }
  );

/** Something a run that was stopped had begun with, and what became of it now. */
export interface Mended extends Pick<Line, "kind" | "name"> {
  readonly now: "cleared" | "left" | "stayed";
}

const mendedOne = (places: Places, unfinished: Unfinished) => {
  const { aside, target } = unfinished.moving;

  if (target.is === "worktree") {
    return mendedWorktree(places, unfinished, target);
  }

  return Effect.sync(() =>
    aside === null || dropAside(target.dir, aside) ? "cleared" : "left"
  );
};

/**
 * Ends what a run that was stopped had begun. A worktree Git still knows goes back under its name, and
 * one it had already forgotten is deleted, as the person had said. Nothing else is touched.
 */
export const mend = (places: Places) =>
  Effect.forEach(unfinishedIn(stepsIn(places)), (unfinished) =>
    Effect.gen(function* () {
      const { moving } = unfinished;
      const { back, kind, name, run } = moving;
      const now = yield* mendedOne(places, unfinished);

      yield* writeOf(
        { places, run },
        moving,
        now === "cleared"
          ? { back, step: "cleared" }
          : { step: now, why: "unsure" }
      );

      return { kind, name, now } satisfies Mended;
    })
  );

/** A request to clear that was refused whole, before anything was touched. */
export class ClearRefused extends Schema.TaggedError<ClearRefused>()(
  "ClearRefused",
  { why: Schema.Literals(["malformed", "not-looked", "old", "no-such-line"]) }
) {}

/** What a person asked to clear, and whom to tell how it goes. */
export interface Asking extends Pick<Clearing, "hear"> {
  readonly list: string;
  readonly lines: string;
  /** The list itself, for a caller that has it. Without it, the newest one that was kept. */
  readonly from?: List;
  /** The name of this run in the record. */
  readonly run: string;
}

interface ClearedLine extends Ended {
  readonly line: Line;
}

const restOf = (list: List, ended: readonly ClearedLine[]) => {
  const went = new Set(
    ended.flatMap(({ line, why }) => (why === null ? [line.line] : []))
  );

  const stayed = new Set(
    ended.flatMap(({ line, why }) => (why === null ? [] : [line.line]))
  );

  const rest = {
    lines: list.lines.filter(
      ({ line }) => !went.has(line) && !stayed.has(line)
    ),
    shared: list.shared.flatMap(({ bytes, owners }) => {
      const left = owners.filter((owner) => !went.has(owner));

      return left.length === 0 || left.some((owner) => stayed.has(owner))
        ? []
        : [{ bytes, owners: left }];
    }),
  };

  return {
    ...list,
    shared: rest.shared,
    lines: withBacks(rest),
  } satisfies List;
};

const byRepo = (lines: readonly Line[]) => {
  const repos = new Map<string, { line: Line; target: WorktreeTarget }[]>();

  for (const line of lines) {
    const { target } = line;

    if (target.is === "worktree") {
      const { common } = target;
      repos.set(common, [...(repos.get(common) ?? []), { line, target }]);
    }
  }

  return [...repos];
};

const freeIn = (places: Places) =>
  Effect.gen(function* () {
    const { diskOf } = yield* Host;

    return Option.match(yield* diskOf(places.home), {
      onNone: () => null,
      onSome: ({ total, used }) => total - used,
    });
  });

const clearLines = (clearing: Clearing, lines: readonly Line[]) =>
  Effect.gen(function* () {
    const { hear, list, places, run } = clearing;
    const ended: ClearedLine[] = [];

    const goingWith = (line: Line) => {
      const went = ended.flatMap((each) =>
        each.back === null ? [] : [each.line]
      );

      const back =
        line.alone === null
          ? null
          : freedBy(list, [...went, line]) - freedBy(list, went);

      return { ...clearing, back, line } satisfies Going;
    };

    const heard = ({ back, line }: Going, why: Reason | null) => {
      const { kind, name } = line;
      ended.push({ back, kind, line, name, why });

      return hear(line, why);
    };

    const worktrees = Effect.forEach(
      byRepo(lines),
      ([common, trees]) =>
        Effect.scoped(
          Effect.gen(function* () {
            const remote = yield* askRemote(common);

            for (const { line, target } of trees) {
              const going = goingWith(line);
              const why = yield* clearWorktree(going, target, remote);
              const back = why === null ? going.back : null;
              yield* heard({ ...going, back }, why);
            }
          })
        ),
      { discard: true }
    );

    const caches = Effect.forEach(
      lines,
      (line) =>
        Effect.gen(function* () {
          const { target } = line;

          if (target.is !== "worktree") {
            const going = goingWith(line);
            const { back, why } = yield* clearCache(going, target);
            yield* heard({ ...going, back }, why);
          }
        }),
      { discard: true }
    );

    const started = Effect.gen(function* () {
      const free = yield* freeIn(places);
      const at = yield* isoNow;

      return yield* write(places, {
        at,
        free,
        run,
        list: list.list,
        step: "started",
      });
    });

    const finished = Effect.gen(function* () {
      const free = yield* freeIn(places);
      const at = yield* isoNow;
      yield* write(places, { at, free, run, step: "ended" });

      const last = endOf(run, at, ended);
      const rest = restOf(list, ended);
      const { stays } = savedSummary(places);
      const summary = { ...summaryOf(rest, [], last), stays };
      yield* save(places, rest, summary);

      return { last, summary };
    });

    const whole = (yield* started)
      ? Effect.andThen(worktrees, caches)
      : Effect.andThen(Effect.andThen(caches, started), worktrees);

    yield* Effect.onInterrupt(whole, () => finished);

    return yield* finished;
  });

/**
 * Clears what a person asked for, under the lock, and says how it ended. A worktree goes only once its
 * steps are written down, so on a full disk the caches go first and make room for that.
 */
export const clear = (
  places: Places,
  { from, hear, lines: named, list: name, run }: Asking
) =>
  alone(
    places,
    "clearing",
    Effect.gen(function* () {
      const mended = yield* mend(places);
      yield* tidy(places);

      const list = from ?? savedList(places);
      const now = yield* Clock.currentTimeMillis;
      const lines = linesAsked(list, { lines: named, list: name }, now);

      if (list === null || Result.isFailure(lines)) {
        const why = Result.isFailure(lines) ? lines.failure : "not-looked";

        return yield* new ClearRefused({ why });
      }

      const ended = yield* clearLines(
        { hear, list, places, run },
        lines.success
      );

      return { ...ended, mended };
    })
  );

/** Ends what a stopped run had begun, then looks anew, both under the lock. */
export const lookNow = (places: Places) =>
  alone(
    places,
    "looking",
    Effect.gen(function* () {
      const mended = yield* mend(places);

      return { found: yield* look(places), mended };
    })
  );
