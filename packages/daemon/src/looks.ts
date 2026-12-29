import { firstLine, Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { moment } from "@devbox/machine/signed.ts";
import type { Moment } from "@devbox/machine/signed.ts";
import type { Storage } from "@devbox/machine/storage.ts";
import { userManagerEnv } from "@devbox/machine/systemd.ts";
import { DateTime, Effect, Option, Random } from "effect";
import type { FileSystem } from "effect";

import type { CleanNow, CleanReader } from "./clean.ts";

const MINUTE_MS = 60_000;

const HOUR_MS = 60 * MINUTE_MS;

/** The hour of the machine's own clock from which it may make the day's list. */
export const QUIET_HOUR = 3;

/** How long after `QUIET_HOUR` the day's look begins at the latest. Each agent picks its own moment. */
export const QUIET_MS = 2 * HOUR_MS;

/**
 * How long a machine rests after it began to look, whoever asks, and how long it leaves a list alone
 * that a hub reads.
 */
export const REST_MS = 10 * MINUTE_MS;

/**
 * How long after it starts an agent first thinks of a look. A machine that has just booted is busy, and
 * one that crashes over and over never gets to it.
 */
export const SETTLE_MS = 5 * MINUTE_MS;

/** The longest a look takes. One that hangs would keep every other look and clear out. */
export const LONGEST_LOOK_MS = 30 * MINUTE_MS;

const DISK_MS = 5000;

/** How much of a disk is in use when the hub's page begins to warn of it. */
export const FULL = 0.8;

const FIRST_TO_KILL = 1000;

// WARNING: `nice` counts only among the processes of one systemd unit, so a look that must come after everything else needs a unit of its own.
const WHEN_IDLE = [
  `{ echo ${FIRST_TO_KILL} >/proc/self/oom_score_adj; } 2>/dev/null`,
  "for weight in idle 1; do",
  '  scope="systemd-run --user --scope --quiet --collect -p CPUWeight=$weight"',
  "  if $scope true; then",
  '    set -- $scope "$@"',
  "    break",
  "  fi",
  "done 2>/dev/null",
  'if ionice -c 3 true 2>/dev/null; then set -- ionice -c 3 "$@"; fi',
  'exec nice -n 19 "$@" >/dev/null',
].join("\n");

export interface LooksOptions {
  readonly home: string;
  /** What the lines it says begin with, such as spoke. */
  readonly who: string;
  readonly cleanReader: CleanReader;
}

/** What a hub that asks for a look is told, or `begin` where nothing speaks against one. */
export type MayLook =
  | { readonly kind: "begin" }
  | { readonly kind: "busy" }
  | { readonly kind: "rests"; readonly looked: string };

const ageOf = ({ at }: Storage, { wall }: Moment) => {
  const age = at === null ? Infinity : wall - Date.parse(at);

  // WARNING: a list from a time still to come was made before somebody set the clock back.
  return age >= 0 ? age : Infinity;
};

const since = (then: Option.Option<Moment>, { steady }: Moment) =>
  Option.match(then, {
    onNone: () => Infinity,
    onSome: (at) => steady - at.steady,
  });

const quietBefore = (wall: number, offsetMs: number) => {
  const at = new Date(wall);
  at.setHours(QUIET_HOUR, 0, 0, offsetMs);

  if (at.getTime() > wall) {
    at.setDate(at.getDate() - 1);
  }

  return at.getTime();
};

/**
 * When this machine looks at what can be cleared: when a hub asks, once a night, when the disk of the
 * home passes `FULL` and the list is over an hour old, and at once after a clear was stopped, since the
 * next look puts back what that one had moved. A machine that was off at night looks when it is back.
 * But for that clear, two looks begin at least `REST_MS` apart, none begins by itself that soon after a
 * hub read the list, and one that failed is not tried again for an hour.
 *
 * A look is `devbox clean` in a process of its own, which keeps going when this one ends. The agent
 * reads what it wrote and never waits for it: `begin` starts one and is done. `isBusy` says whether this
 * machine looks or clears now, whoever asked. `wasRead` says that a hub reads the list. `byItself` has
 * `begins` start a look whenever one is due, for as long as the scope lasts.
 */
export const looksHere = ({ cleanReader, home, who }: LooksOptions) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const scope = yield* Effect.scope;
    const offsetMs = Math.floor((yield* Random.next) * QUIET_MS);
    let isLooking = false;
    let hasFailed = false;
    let begun = Option.none<Moment>();
    let read = Option.none<Moment>();
    let wasFull = true;
    let filled = Option.none<Moment>();

    const wasRead = Effect.map(moment, (at) => {
      read = Option.some(at);
    });

    const look = Effect.gen(function* () {
      const ran = yield* host.run(
        [
          "/bin/sh",
          "-c",
          WHEN_IDLE,
          "devbox-look",
          ...host.self,
          "clean",
          "--list",
          "--json",
        ],
        { env: yield* userManagerEnv, timeoutMs: LONGEST_LOOK_MS }
      );

      hasFailed = ran.code !== 0;

      yield* out.log(
        hasFailed
          ? `${who}: the look at what can be cleared ended with status ${ran.code}. ${firstLine(ran.stderr)}`.trim()
          : `${who}: looked at what can be cleared`
      );
    });

    const begin = Effect.gen(function* () {
      isLooking = true;
      begun = Option.some(yield* moment);

      yield* look.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            isLooking = false;
          })
        ),
        Effect.forkIn(scope)
      );
    });

    const isBusyBy = (now: Option.Option<CleanNow>) =>
      isLooking ||
      Option.exists(now, ({ storage }) => storage.state !== "ready");

    const isBusy = Effect.map(cleanReader.now(home), isBusyBy);

    const mayLook = Effect.gen(function* () {
      const now = yield* cleanReader.now(home);

      if (isBusyBy(now)) {
        return { kind: "busy" } satisfies MayLook;
      }

      const at = yield* moment;

      const age = Option.match(now, {
        onNone: () => Infinity,
        onSome: ({ storage }) => ageOf(storage, at),
      });

      const rested = Math.min(age, since(begun, at));

      return rested < REST_MS
        ? ({
            kind: "rests",
            looked: DateTime.formatIso(DateTime.makeUnsafe(at.wall - rested)),
          } satisfies MayLook)
        : ({ kind: "begin" } satisfies MayLook);
    });

    const watchDisk = Effect.gen(function* () {
      const disk = yield* host
        .diskOf(home)
        .pipe(Effect.timeoutOption(DISK_MS), Effect.map(Option.flatten));

      const isFull = Option.match(disk, {
        onNone: () => wasFull,
        onSome: ({ total, used }) => used >= total * FULL,
      });

      if (!isFull) {
        filled = Option.none();
      } else if (!wasFull) {
        filled = Option.some(yield* moment);
      }

      wasFull = isFull;
    });

    const isDue = Effect.gen(function* () {
      yield* watchDisk;
      const now = yield* cleanReader.now(home);
      const at = yield* moment;

      const rested = since(begun, at);

      if (
        Option.isNone(now) ||
        isBusyBy(now) ||
        (hasFailed && rested < HOUR_MS)
      ) {
        return false;
      }

      const { isCut, storage } = now.value;
      const age = ageOf(storage, at);

      if (isCut) {
        return true;
      }

      const hasFilled = Option.exists(
        filled,
        ({ steady }) => age >= Math.max(HOUR_MS, at.steady - steady)
      );

      const isOfToday =
        age < QUIET_MS || at.wall - age >= quietBefore(at.wall, offsetMs);

      return (
        Math.min(rested, since(read, at), age) >= REST_MS &&
        (hasFilled || !isOfToday)
      );
    });

    const byItself = (
      begins: Effect.Effect<unknown, never, FileSystem.FileSystem | Host>
    ) =>
      Effect.flatMap(isDue, (due) => (due ? begins : Effect.void)).pipe(
        Effect.andThen(Effect.sleep(MINUTE_MS)),
        Effect.forever,
        Effect.delay(SETTLE_MS),
        Effect.forkIn(scope)
      );

    return { begin, byItself, isBusy, mayLook, wasRead };
  });
