import path from "node:path";

import { Effect, FileSystem, Option, Schedule, Schema } from "effect";

import { pathsOf } from "./config.ts";
import { Host } from "./host.ts";
import { lockFile } from "./lock.ts";

/**
 * The note that a process is setting this machine up: installing the tools, browser libraries,
 * skills and the rest after T3 Code starts. It names that process by its id and its command line,
 * so a note whose process is gone, or whose id another program took since, says nothing.
 */
export const setupMarker = (data: string) =>
  path.join(pathsOf(data).logs, "setup.json");

const Marker = Schema.fromJsonString(
  Schema.Struct({ pid: Schema.Int, argv: Schema.Array(Schema.String) })
);

const NO_ARGV: readonly string[] = [];

const sameArgv = (a: readonly string[], b: readonly string[]) =>
  a.length > 0 && a.length === b.length && a.every((arg, i) => arg === b[i]);

/**
 * The id of the process the note names, while that process still runs with the command line the
 * note holds: the evidence that the machine is setting itself up. None otherwise.
 */
export const settingUpBy = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    const marker = Option.flatMap(
      yield* fs.readFileString(setupMarker(data)).pipe(Effect.option),
      Schema.decodeUnknownOption(Marker)
    );

    if (Option.isNone(marker)) {
      return Option.none<number>();
    }

    const { pid, argv } = marker.value;

    const alive = (yield* host.processes).some(
      (p) => p.pid === pid && sameArgv(argv, p.argv)
    );

    return alive ? Option.some(pid) : Option.none<number>();
  });

/** Whether a process is setting this machine up, as `settingUpBy` judges it. */
export const isSettingUp = (data: string) =>
  Effect.map(settingUpBy(data), Option.isSome);

/** The process that sets the machine up, as `settingUpBy` judges it, when it is not this one. */
export const setUpElsewhere = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    return Option.filter(yield* settingUpBy(data), (pid) => pid !== host.pid);
  });

const noteSelf = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const file = setupMarker(data);
    const self = (yield* host.processes).find((p) => p.pid === host.pid);

    const text = Schema.encodeSync(Marker)({
      pid: host.pid,
      argv: self?.argv ?? NO_ARGV,
    });

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(`${file}.tmp`, `${text}\n`);
    yield* fs.rename(`${file}.tmp`, file);
  }).pipe(Effect.ignore);

const LOCK_EVERY_MS = 50;
const LOCK_TRIES = 200;

const lockNote = (data: string) =>
  Effect.acquireRelease(
    lockFile(`${setupMarker(data)}.lock`).pipe(
      Effect.retry({
        while: ({ held }) => held,
        times: LOCK_TRIES,
        schedule: Schedule.spaced(LOCK_EVERY_MS),
      }),
      Effect.option
    ),
    (lock) =>
      Effect.sync(() => {
        Option.map(lock, (held) => {
          held.close();
        });
      }),
    { interruptible: true }
  );

/**
 * Notes that this process sets the machine up, unless another process that runs does: then it
 * leaves that note, and gives that process's id. Processes that do this at the same moment go one
 * at a time, so one of them wins. A note it cannot write is no note, and a lock it cannot have
 * within 10 s holds it up no longer.
 */
export const claimSetup = (data: string) =>
  lockNote(data).pipe(
    Effect.andThen(setUpElsewhere(data)),
    Effect.tap((other) =>
      Option.isNone(other) ? noteSelf(data) : Effect.void
    ),
    Effect.scoped
  );

/** Takes this process's note away, and leaves one another process wrote. */
export const releaseSetup = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    if (Option.contains(yield* settingUpBy(data), host.pid)) {
      yield* fs.remove(setupMarker(data), { force: true });
    }
  }).pipe(Effect.ignore);

/** Runs `effect` with this process noted as setting the machine up, as `claimSetup` notes it, and takes the note away after. */
export const whileSettingUp = <A, E, R>(
  data: string,
  effect: Effect.Effect<A, E, R>
) =>
  Effect.andThen(claimSetup(data), Effect.ensuring(effect, releaseSetup(data)));
