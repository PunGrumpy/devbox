import { readClear } from "@devbox/daemon/clean.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { RUN_ID } from "@devbox/machine/fields.ts";
import { formatBytes, Output } from "@devbox/machine/output.ts";
import { CLEARED } from "@devbox/machine/storage.ts";
import type { Cleared, Reason } from "@devbox/machine/storage.ts";
import { Effect, Result, Schema } from "effect";
import { Argument, Command } from "effect/cli";

import { pipedIn } from "../stdin.ts";
import { clear } from "./clear.ts";
import { cutTo, linesAsked } from "./list.ts";
import type { Line, Refused } from "./list.ts";
import { savedList } from "./look.ts";
import { placesHere } from "./places.ts";
import { calledOf, MENDED, WHY } from "./words.ts";

class NotCleared extends Schema.TaggedError<NotCleared>()("NotCleared", {
  message: Schema.String,
}) {}

const MOST_CHARS = 4096;

const REFUSED = {
  malformed:
    "nothing was cleared: what the hub names is not written as it should be",
  "not-looked": "nothing was cleared: this machine has no list yet",
  old: "nothing was cleared: this machine has made a newer list since",
  "no-such-line": "nothing was cleared: the list has no such line anymore",
} as const satisfies Record<Refused, string>;

const refused = (why: Refused) => new NotCleared({ message: REFUSED[why] });

// WARNING: the hub's page reads how far a clear is out of these lines, `clean: <kind> <n> of <all>` and `clean: <kind> went <n>, stayed <n>`.
const makeHear = (lines: readonly Line[]) =>
  Effect.map(Output, ({ line: print }) => {
    const left = new Map(
      CLEARED.map((kind) => [
        kind,
        lines.filter((line) => line.kind === kind).length,
      ])
    );

    const whole = new Map(left);
    const stayed = new Map<Cleared, number>();

    const sayStep = (kind: Cleared) => {
      const of = whole.get(kind) ?? 0;

      return print(`clean: ${kind} ${of - (left.get(kind) ?? 0) + 1} of ${of}`);
    };

    const sayNextKind = Effect.suspend(() => {
      const next = CLEARED.find((kind) => (left.get(kind) ?? 0) > 0);

      return next === undefined ? Effect.void : sayStep(next);
    });

    const hear = (line: Line, why: Reason | null) =>
      Effect.gen(function* () {
        const { kind } = line;
        const more = (left.get(kind) ?? 1) - 1;
        const kept = (stayed.get(kind) ?? 0) + (why === null ? 0 : 1);
        left.set(kind, more);
        stayed.set(kind, kept);

        yield* print(
          why === null
            ? `clean: ${calledOf(line)} went`
            : `clean: ${calledOf(line)} stayed. ${WHY[why]}`
        );

        if (more === 0) {
          const went = (whole.get(kind) ?? 0) - kept;
          yield* print(`clean: ${kind} went ${went}, stayed ${kept}`);
        }

        yield* more === 0 ? sayNextKind : sayStep(kind);
      });

    return { begin: sayNextKind, hear };
  });

const clearNamed = (run: string) =>
  Effect.gen(function* () {
    const { line: print } = yield* Output;
    const asked = readClear(yield* pipedIn(MOST_CHARS));

    if (Result.isFailure(asked)) {
      return yield* refused("malformed");
    }

    const places = yield* placesHere;
    const lines = linesAsked(savedList(places), asked.success);

    if (Result.isFailure(lines)) {
      return yield* refused(lines.failure);
    }

    const { begin, hear } = yield* makeHear(lines.success);
    yield* begin;

    const { last, mended } = yield* clear(places, {
      ...asked.success,
      hear,
      run,
    });

    yield* Effect.forEach(
      mended,
      ({ name, now: became }) =>
        print(
          `clean: a clear before this one was stopped. ${cutTo(name)} ${MENDED[became]}`
        ),
      { discard: true }
    );

    return yield* print(`clean: ${formatBytes(last.back)} came back`);
  });

const COULD_NOT = new NotCleared({
  message:
    "devbox stopped on something it did not expect. Run devbox clean on this machine to see what",
});

const BUSY = new NotCleared({
  message: "nothing was cleared: this machine is looking or clearing already",
});

const sayable = (error: Effect.Error<ReturnType<typeof clearNamed>>) => {
  if (error._tag === "NotCleared") {
    return error;
  }

  if (error._tag === "ClearRefused") {
    return refused(error.why);
  }

  return error._tag === "LockFailed" && error.held ? BUSY : COULD_NOT;
};

// WARNING: a member of the hub can read this command's output, and an error of the system names a path, so none of them is printed.
/**
 * Clears what a person picked on the hub's page, as the workspace agent asks for it on stdin, with
 * `run` as its name in the record. The machine judges each thing again before it goes.
 */
export const listed = Command.make(
  "listed",
  {
    run: Argument.String("run").pipe(
      Argument.withDescription("the name of the run the agent began for it")
    ),
  },
  ({ run }) =>
    Effect.gen(function* () {
      if (!RUN_ID.test(run)) {
        return yield* new UsageError({
          message: "that is not the name of a run",
          hint: "the hub's page starts this. Run devbox clean to clear this machine by hand",
        });
      }

      return yield* clearNamed(run).pipe(
        Effect.mapError(sayable),
        Effect.catchDefect(() => Effect.fail(COULD_NOT))
      );
    })
).pipe(
  Command.withDescription(
    "Clear what the hub names on stdin from the list this machine made last. The hub's page runs it, and devbox clean does the same by hand"
  )
);
