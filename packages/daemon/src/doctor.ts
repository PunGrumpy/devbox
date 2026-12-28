import { Host } from "@devbox/machine/host.ts";
import { osHere } from "@devbox/machine/system.ts";
import type { Doctor } from "@devbox/machine/vitals.ts";
import { DateTime, Effect, Option, Schema } from "effect";

/** How long after one look at `t3os doctor` ends the next begins. A look costs 4 s of CPU. */
export const LOOK_EVERY_MS = 60 * 60_000;

/**
 * How long after it starts a spoke or a workspace agent first looks. A machine that has just booted
 * is still starting what the doctor checks, and one that crashes over and over never gets to it.
 */
export const FIRST_LOOK_MS = 2 * 60_000;

/** The longest a look takes. The doctor gives up on its own checks after 75 s and says so. */
export const LOOK_MS = 90_000;

const MOST_BYTES = 256 * 1024;

/** How many of the checks that did not pass keep their detail, so a report has room for them all. */
export const MOST_DETAILS = 12;

/** The most characters of a check's detail that leave the machine. */
export const MOST_DETAIL_CHARS = 240;

const DOCTOR = ["t3os", "doctor", "--share"];

const NOT_PASSED = ["FAIL", "WARN"];

const Printed = Schema.fromJsonString(
  Schema.Tuple([
    Schema.Struct({
      checks: Schema.Record(
        Schema.String,
        Schema.Struct({ status: Schema.String, detail: Schema.String })
      ),
    }),
  ])
);

const clipped = (detail: string) =>
  detail.length > MOST_DETAIL_CHARS
    ? `${detail.slice(0, MOST_DETAIL_CHARS - 1)}…`
    : detail;

/**
 * The checks that did not pass in what `t3os doctor --share` printed, the failed ones first. None
 * where it is not that, and where it names no check at all, as a doctor that ran out of time does.
 */
export const failedIn = (printed: string) =>
  Schema.decodeUnknownOption(Printed)(printed).pipe(
    Option.map(([{ checks }]) => Object.entries(checks)),
    Option.filter((checks) => checks.length > 0),
    Option.map(
      (checks) =>
        NOT_PASSED.flatMap((status) =>
          checks.filter(([, check]) => check.status === status)
        ).map(([check, { detail, status }], index) => ({
          check,
          status,
          detail: index < MOST_DETAILS ? clipped(detail) : "",
        })) satisfies Doctor["failed"]
    )
  );

/**
 * Looks at `t3os doctor` once an hour at most, in the scope it is given, and gives what it found
 * last at once, without waiting for a look. A machine without t3os is never asked. A look that got
 * no answer leaves the one before, whose `checkedAt` says how old it is.
 *
 * The doctor exits with 1 when a check failed, so only what it printed says whether it answered.
 */
export const doctorHere = Effect.gen(function* () {
  let found = Option.none<Doctor>();

  const look = Effect.gen(function* () {
    const host = yield* Host;
    const os = yield* osHere;

    if (os?.t3os === undefined) {
      found = Option.none();

      return;
    }

    const { stdout } = yield* host.run(DOCTOR, {
      limitBytes: MOST_BYTES,
      timeoutMs: LOOK_MS,
    });

    const checkedAt = DateTime.formatIso(yield* DateTime.now);

    found = Option.orElse(
      Option.map(failedIn(stdout), (failed) => ({ checkedAt, failed })),
      () => found
    );
  });

  yield* look.pipe(
    Effect.andThen(Effect.sleep(LOOK_EVERY_MS)),
    Effect.forever,
    Effect.delay(FIRST_LOOK_MS),
    Effect.forkScoped
  );

  return () => found;
});
