import type { MachineConfig } from "@devbox/machine/config.ts";
import { Aborted, UsageError } from "@devbox/machine/errors.ts";
import { inWords, Output } from "@devbox/machine/output.ts";
import { Effect, Option } from "effect";

import type { Loss } from "./choose.ts";
import { Change, plan } from "./plan.ts";
import type { Context, Facts } from "./plan.ts";
import { openSessions, sessionsInWords } from "./sessions.ts";

const agree = (
  what: string,
  question: string,
  asked: { readonly message: string; readonly hint: string }
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    yield* out.note(what);

    const yes = yield* out
      .confirm(question)
      .pipe(
        Effect.catchTag("NotATerminal", () =>
          Effect.fail(new UsageError(asked))
        )
      );

    if (!yes) {
      return yield* new Aborted();
    }
  });

/**
 * Goes on when the person agrees to lose what the lists of this run leave out. It asks on a terminal,
 * and without one stops with what to add to the command line.
 */
export const mayTakeOff = (losses: readonly Loss[]) => {
  if (losses.length === 0) {
    return Effect.void;
  }

  const names = inWords(losses.flatMap((loss) => loss.names));
  const ids = losses.flatMap((loss) => loss.ids);
  const flags = inWords(losses.map(({ keep }) => keep.split(" ")[0] ?? keep));

  const sessions = ids.includes("t3")
    ? ", and that ends every agent session here"
    : "";

  return agree(
    `${flags} left out what this machine has: ${names}. This run would take ${ids.length === 1 ? "it" : "them"} off${sessions}`,
    `Take off ${names}?`,
    {
      message: `this run would take ${names} off this machine, and there is no terminal to ask on. Nothing changed`,
      hint: `to keep what is here, pass ${losses.map(({ keep }) => keep).join(" ")}. To take it off, add --remove ${ids.join(",")}`,
    }
  );
};

// WARNING: the hub's page finds these words in the log of a copy to tell that it waits for a yes, and page-recipe.test.ts holds the two together.
export const T3_RUNS_ON = "so T3 Code runs on as it was";

const SESSIONS_END = {
  Start: "restarts T3 Code",
  RemoveT3: "takes T3 Code off",
} as const;

/**
 * The plan to go on with. One that would end agent sessions that are open goes on when the person
 * said so with `--restart`, or says so now. A newer T3 Code is no reason to end them, so it waits.
 * The restart a run before this one still owes was agreed to then. `baseDir` is the one the T3 Code
 * that runs now serves, which this run may be moving it from.
 */
export const sparingSessions = (
  config: MachineConfig,
  ctx: Context,
  facts: Facts,
  baseDir: string,
  agreed: { readonly restart: boolean; readonly remove: boolean }
) =>
  Effect.gen(function* () {
    const whole = plan(config, ctx, facts);

    const endOf = ({ changes }: typeof whole) =>
      changes.find(
        (change) =>
          Change.$is("Start")(change) || Change.$is("RemoveT3")(change)
      );

    const end = endOf(whole);

    const isAgreed =
      end !== undefined &&
      (Change.$is("RemoveT3")(end) ? agreed.remove : agreed.restart);

    if (!facts.live || end === undefined || isAgreed) {
      return whole;
    }

    const open = yield* openSessions(baseDir);

    if (Option.contains(open, 0)) {
      return whole;
    }

    const waiting = plan(config, ctx, {
      ...facts,
      t3: { ...facts.t3, waits: true },
    });

    const still = endOf(waiting);

    if (still === undefined) {
      return waiting;
    }

    if (Change.$is("Start")(still) && facts.restartOwed) {
      return whole;
    }

    const does = SESSIONS_END[still._tag];

    const why = Change.$is("Start")(still)
      ? still.why
      : "t3 is not one of --apps here";

    const ends = `This run ${does}, because ${why}. That ends ${sessionsInWords(open)}`;

    yield* agree(ends, "Go on?", {
      message: `this run ${does}, because ${why}, and that ends ${sessionsInWords(open)}. There is no terminal to ask on, ${T3_RUNS_ON}`,
      hint: Change.$is("Start")(still)
        ? "add --restart to go on all the same"
        : "add t3 to --apps to keep it, or --remove t3 to take it off",
    });

    return whole;
  });
