import path from "node:path";

import {
  dotfilesFolder,
  isAsPut,
  loadingCurrent,
  stateIn,
  topOf,
} from "@devbox/machine/dotfiles-here.ts";
import type { State, StateFile } from "@devbox/machine/dotfiles-here.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import { Disk } from "@devbox/machine/safe-folder.ts";
import type { There } from "@devbox/machine/safe-folder.ts";
import { Effect, FileSystem, Option } from "effect";

import {
  carryOut,
  cutOff,
  finish,
  inVersion,
  isSameHome,
  newRun,
  ownFolder,
  writeDown,
} from "./dotfiles-run.ts";
import type { Run, RunMove, Went } from "./dotfiles-run.ts";
import { DotfilesFailed, lookAt } from "./dotfiles-writer.ts";
import type { Kit, Put, Saw } from "./dotfiles-writer.ts";
import { shellSource } from "./shell.ts";

const NO_ROOM = new Set(["ENOSPC", "EDQUOT"]);

const said = (error: Error & { readonly code?: string }) =>
  NO_ROOM.has(error.code ?? "")
    ? "there is no room left on the disk"
    : `the disk answered ${error.code ?? error.name}`;

/** Runs `work` on this machine's files. What the disk refuses is said by its code, never by what a file holds. */
export const onDisk = <A>(home: string, data: string, work: (kit: Kit) => A) =>
  Effect.flatMap(Disk, (disk) =>
    Effect.try({
      try: () => work({ data, disk, home }),
      catch: (error) => {
        if (error instanceof DotfilesFailed) {
          return error;
        }

        return new DotfilesFailed({
          message: `devbox cannot change dotfiles here: ${error instanceof Error ? said(error) : "the disk did not answer"}`,
          hint: "once that is mended, run `devbox dotfiles`, which finishes what was begun",
        });
      },
    })
  );

/**
 * Holds this machine's dotfiles until the scope ends, so two runs never change them at once. None where
 * another one holds them.
 */
export const holding = (home: string, data: string) =>
  Effect.andThen(
    onDisk(home, data, ownFolder),
    Effect.acquireRelease(
      lockFile(path.join(dotfilesFolder(data), "lock")).pipe(Effect.option),
      (lock) =>
        Effect.sync(() => {
          Option.getOrNull(lock)?.close();
        })
    )
  );

/** What was at a place, as a run writes it down. */
export const sawIn = (there: There) => {
  if (there.kind === "file") {
    return { kind: "file", sha256: there.sha256 } satisfies Saw;
  }

  return there.kind === "link" ? there : ({ kind: "nothing" } satisfies Saw);
};

/** The two lines that load the version in use, at the top of the machine's own file. */
export const loads = (
  data: string,
  file: Pick<StateFile, "at" | "path">,
  alone: boolean
) =>
  ({
    alone,
    kind: "top",
    orNothing: false,
    text: loadingCurrent(data, file),
  }) satisfies Put;

/** The file as the version `hash` has it. */
export const placed = (
  hash: string,
  file: Pick<StateFile, "path" | "runs" | "sha256">
) =>
  ({
    kind: "file",
    from: inVersion(hash, file.path),
    mode: file.runs ? 0o700 : 0o600,
    sha256: file.sha256,
  }) satisfies Put;

const isMissing = (isNew: boolean, file: StateFile, now: There) => {
  if (now.kind === "nothing") {
    return isNew;
  }

  if (now.kind === "link") {
    return now.target === shellSource(file.at);
  }

  if (now.kind !== "file" || file.how === "placed") {
    return false;
  }

  return isNew || topOf(now.bytes).top.length > 0;
};

const restores = (kit: Kit, { files, hash }: State, isNew: boolean) =>
  files.flatMap((file) => {
    const now = lookAt(kit, file);

    if (
      file.put === "kept" ||
      isAsPut(kit.data, file, now) ||
      !isMissing(isNew, file, now)
    ) {
      return [];
    }

    return [
      {
        root: file.root,
        at: file.at,
        path: file.path,
        how: file.how,
        saw: sawIn(now),
        put:
          file.how === "loaded"
            ? loads(kit.data, file, false)
            : placed(hash, file),
      } satisfies RunMove,
    ];
  });

/** Writes `run` down, carries it out and ends it. */
export const goThrough = (kit: Kit, run: Run) => {
  writeDown(kit, run);
  const went = carryOut(kit, run);
  finish(kit, run, went);

  return went;
};

const restore = (kit: Kit) => {
  const state = Option.getOrNull(stateIn(kit.data, kit.disk));

  if (state === null) {
    return [];
  }

  const isNew = !isSameHome(kit);
  const moves = restores(kit, state, isNew);

  if (moves.length === 0 && !isNew) {
    return [];
  }

  return goThrough(kit, {
    ...newRun(kit),
    moves,
    what: "restore",
    undoes: null,
    from: state,
    to: state,
  });
};

/** Finishes the run that was cut off here, and says how each file went, or null where none was. */
export const finishCutOff = (kit: Kit) => {
  const run = cutOff(kit);

  if (run === null) {
    return null;
  }

  const went = carryOut(kit, run);
  finish(kit, run, went);

  return went;
};

const wentWell = (went: Went) =>
  went.filter(({ outcome }) => outcome.kind === "done").length;

/** The two folders a file's place can be in. */
export type Roots = Pick<Kit, "data" | "home">;

/** A place as a person knows it. */
export const placeName = (
  { data, home }: Roots,
  { at, root }: Pick<StateFile, "at" | "root">
) => (root === "home" || data === home ? `~/${at}` : path.join(data, at));

/** Says of each file that is not as the run meant it why that is. */
export const sayLeft = (roots: Roots, went: Went) =>
  Effect.gen(function* () {
    const out = yield* Output;

    for (const { move, outcome } of went) {
      if (outcome.kind !== "done") {
        yield* out.warn(
          `dotfiles: left ${placeName(roots, move)} as it is, ${outcome.kind === "changed" ? "it changed since you were shown it" : outcome.why}`
        );
      }
    }
  });

/**
 * Finishes a run that was cut off, and puts back what a home that was made anew since lacks. It asks
 * nothing, since a person said yes to these files on this machine, and never writes over one. Whatever
 * stops it, `devbox serve` goes on.
 */
export const settleDotfiles = (home: string, data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (!(yield* fs.exists(dotfilesFolder(data)))) {
      return;
    }

    if (Option.isNone(yield* holding(home, data))) {
      return yield* out.log("dotfiles: another devbox changes them now");
    }

    const finished = yield* onDisk(home, data, finishCutOff);

    if (finished !== null) {
      yield* out.log("dotfiles: finished a run that was cut off");
      yield* sayLeft({ data, home }, finished);
    }

    const restored = yield* onDisk(home, data, restore);

    if (restored.length > 0) {
      yield* out.log(
        `dotfiles: put back ${plural(wentWell(restored), "file")} of the set this machine has`
      );
      yield* sayLeft({ data, home }, restored);
    }
  }).pipe(
    Effect.scoped,
    Effect.catch((error) =>
      Effect.flatMap(Output, (out) => out.warn(`dotfiles: ${error.message}`))
    )
  );
