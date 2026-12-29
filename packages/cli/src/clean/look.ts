import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import type { LockFailed } from "@devbox/machine/lock.ts";
import { CLEARED, MAX_LINES, Storage } from "@devbox/machine/storage.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, Option, Schema } from "effect";

import { CACHES, findCache } from "./caches.ts";
import { orNull } from "./folder.ts";
import { heldNow } from "./held.ts";
import { keptHere, ofRoot } from "./kept.ts";
import { List, sharesOf, summaryOf, withBacks } from "./list.ts";
import type { Stay } from "./list.ts";
import { makeOwn } from "./places.ts";
import type { Places } from "./places.ts";
import { clearedLately, isoNow, lastIn, stepsIn } from "./record.ts";
import { reposHere, treesOf } from "./repos.ts";
import { sortedCache, sortedRepo } from "./sort.ts";
import type { Candidate } from "./sort.ts";
import { t3In, worktreesOf } from "./threads.ts";
import { measure } from "./walk.ts";
import type { Item, Measured } from "./walk.ts";

/** What a look found: the list of what can go, what stays, and what a hub gets of both. */
export interface Look {
  readonly list: List;
  readonly stays: readonly Stay[];
  readonly summary: Storage;
}

const AT_ONCE = 8;

const NOTHING: Item = { dirs: [], how: "size" };

const orderOf = ({ kind }: Candidate) => CLEARED.indexOf(kind);

/**
 * Makes the list of what can go: by kind, the largest first, and of the worktrees no more than a list
 * holds. What takes nothing from the disk is not on it, nor what the reading found trouble in.
 */
export const listOf = (
  candidates: readonly Candidate[],
  measured: Measured,
  at: string
) => {
  const shares = sharesOf(measured.shared);

  const going = candidates.flatMap((candidate, was) => {
    const read = measured.items[was];
    const back = (read?.alone ?? 0) + (shares.get(was) ?? 0);

    const isEmpty =
      candidate.item !== null && read?.alone !== null && back === 0;

    return read?.trouble === null && !isEmpty ? [{ back, candidate, was }] : [];
  });

  const sorted = going.toSorted(
    (a, b) => orderOf(a.candidate) - orderOf(b.candidate) || b.back - a.back
  );

  const trees = sorted.filter(
    ({ candidate }) => candidate.kind === "worktrees"
  );

  const least = new Set(
    trees.slice(MAX_LINES - (sorted.length - trees.length))
  );

  const kept = sorted.filter((each) => !least.has(each));
  const lineOf = new Map(kept.map(({ was }, i) => [was, i + 1]));

  const goes = {
    lines: kept.map(({ candidate: { item, ...rest }, was }, i) => ({
      ...rest,
      line: i + 1,
      alone: item === null ? null : (measured.items[was]?.alone ?? null),
      back: null,
    })),
    shared: measured.shared.flatMap(({ bytes, owners }) => {
      const lines = owners.flatMap((owner) => lineOf.get(owner) ?? []);

      return lines.length === owners.length ? [{ bytes, owners: lines }] : [];
    }),
  };

  return {
    at,
    list: randomBytes(12).toString("hex"),
    partial: measured.partial || least.size > 0,
    lines: withBacks(goes),
    shared: goes.shared,
  } satisfies List;
};

const troubledOf = (candidates: readonly Candidate[], { items }: Measured) =>
  candidates.flatMap(({ kind, name, repo }, i) => {
    const trouble = items[i]?.trouble ?? null;

    return trouble === null
      ? []
      : [
          {
            kind,
            name,
            repo,
            count: 1,
            size: null,
            why: [trouble],
          } satisfies Stay,
        ];
  });

/** devbox's own folder, which is all that what a look or a clear kept is read from. */
type Kept = Pick<Places, "own">;

const filesOf = ({ own }: Kept) => ({
  list: path.join(own, "list.json"),
  summary: path.join(own, "summary.json"),
  lock: path.join(own, "lock"),
});

const ListText = Schema.fromJsonString(List);

const SummaryText = Schema.fromJsonString(Storage);

const PRIVATE = Option.some(0o600);

const saveSummary = (places: Places, summary: Storage) =>
  writeWhole(
    filesOf(places).summary,
    Schema.encodeSync(SummaryText)(summary),
    PRIVATE
  ).pipe(Effect.ignore);

/** Keeps a list and its summary where only this user reads them. A full disk takes neither, and that stops nothing. */
export const save = (places: Places, list: List, summary: Storage) =>
  Effect.gen(function* () {
    const files = filesOf(places);

    yield* writeWhole(
      files.list,
      Schema.encodeSync(ListText)(list),
      PRIVATE
    ).pipe(Effect.ignore);

    yield* saveSummary(places, summary);
  });

/** Says how the newest clear ended, before a look has found what is left. */
export const saveLast = (places: Places) =>
  saveSummary(places, {
    ...savedSummary(places),
    last: lastIn(stepsIn(places)),
  });

/** The newest list, or null before the first look. */
export const savedList = (places: Kept) =>
  Option.getOrNull(
    Schema.decodeUnknownOption(ListText)(
      orNull(() => readFileSync(filesOf(places).list, "utf-8"))
    )
  );

const NOT_YET: Storage = {
  at: null,
  list: null,
  state: "ready",
  back: 0,
  partial: false,
  goes: [],
  stays: [],
  last: null,
};

/** What was last known of this machine's storage. */
export const savedSummary = (places: Kept) =>
  Option.getOrElse(
    Schema.decodeUnknownOption(SummaryText)(
      orNull(() => readFileSync(filesOf(places).summary, "utf-8"))
    ),
    () => NOT_YET
  );

/**
 * Runs `task` while no other look or clear goes on, and fails at once with `held` when one does. The
 * summary says in the meantime what is going on, and a task that fails has done nothing.
 */
export const alone = <A, E, R>(
  places: Places,
  state: "looking" | "clearing",
  task: Effect.Effect<A, E, R>
) =>
  Effect.gen(function* () {
    yield* makeOwn(places);

    return yield* Effect.acquireUseRelease(
      lockFile(filesOf(places).lock),
      () =>
        Effect.andThen(
          saveSummary(places, { ...savedSummary(places), state }),
          Effect.tapError(task, () =>
            saveSummary(places, { ...savedSummary(places), state: "ready" })
          )
        ),
      (lock) =>
        Effect.sync(() => {
          lock.close();
        })
    );
  });

const isHeld = (places: Kept) =>
  Effect.match(lockFile(filesOf(places).lock), {
    onFailure: ({ held }: LockFailed) => held,
    onSuccess: (lock) => {
      lock.close();

      return false;
    },
  });

/**
 * What a machine tells a hub about its storage: the summary of its newest list, and what goes on now.
 * `isCut` says that a look or a clear was stopped before its end, and that nothing goes on since.
 */
export const storageNow = (places: Kept) =>
  Effect.gen(function* () {
    const summary = savedSummary(places);
    const isAtRest = summary.state === "ready";
    const isCut = !isAtRest && !(yield* isHeld(places));

    return {
      isCut,
      storage: isCut
        ? ({ ...summary, state: "ready" } satisfies Storage)
        : summary,
    };
  });

/**
 * Looks at what fills this machine: judges each worktree and cache, then reads the size of what can go,
 * and last of what stays. It changes nothing outside devbox's own folder.
 */
export const look = (places: Places) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const at = yield* isoNow;
    const held = heldNow(places.proc);
    const t3 = places.t3.map(t3In);

    const repos = reposHere(
      places.home,
      t3.flatMap(({ projects }) => projects),
      places.t3.map(worktreesOf)
    );

    const trees = yield* Effect.forEach(repos, treesOf, {
      concurrency: AT_ONCE,
    });

    const caches = yield* Effect.forEach(CACHES, (cache) =>
      findCache(cache, places)
    );

    const [ofRepos, ofCaches] = yield* Effect.all(
      [
        Effect.forEach(
          repos,
          (repo, i) => sortedRepo(repo, trees[i] ?? null, { held, t3 }),
          { concurrency: AT_ONCE }
        ),
        Effect.forEach(caches.flat(), (cache) => sortedCache(cache, held)),
      ],
      { concurrency: 2 }
    );

    const steps = stepsIn(places);
    const lately = clearedLately(steps, at);
    const sorted = [...ofRepos.flat(), ...ofCaches.flat()];

    // WARNING: a cache with no size would be offered forever, so one that went today waits for tomorrow.
    const candidates = sorted.flatMap(({ goes }) =>
      goes.filter(({ item, kind }) => item !== null || !lately.has(kind))
    );

    const shown = [
      ...sorted.flatMap(({ stays }) => stays),
      ...keptHere(places, [
        ...trees.flatMap((each) => (each ?? []).map((tree) => tree.path)),
        ...candidates.flatMap(({ target }) =>
          target.is === "worktree" ? [] : [target.dir]
        ),
      ]),
    ];

    const { memory } = yield* host.vitals(places.home);

    const measured = yield* measure(
      [...candidates, ...shown].map(({ item }) => item ?? NOTHING),
      { memory: memory.total - memory.used, uid: host.uid }
    );

    const list = listOf(candidates, measured, at);

    const stays = [
      ...shown.map(({ item, stay }, i) => ({
        ...stay,
        size:
          item === null
            ? null
            : (measured.items[candidates.length + i]?.alone ?? null),
      })),
      ...troubledOf(candidates, measured),
      ...ofRoot(host.rootDir),
    ];

    const summary = summaryOf(list, stays, lastIn(steps));
    yield* save(places, list, summary);

    return { list, stays, summary } satisfies Look;
  });
