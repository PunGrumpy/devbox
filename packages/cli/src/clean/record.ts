import { readFileSync } from "node:fs";
import path from "node:path";

import { shellQuote } from "@devbox/machine/settings.ts";
import { CLEARED, NAMED_STAYED, REASONS } from "@devbox/machine/storage.ts";
import type { Reason, Storage } from "@devbox/machine/storage.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { DateTime, Effect, FileSystem, Option, Schema } from "effect";

import { orNull } from "./folder.ts";
import { mainOf } from "./git.ts";
import { cutTo, Target } from "./list.ts";
import type { Line, WorktreeTarget } from "./list.ts";
import type { Places } from "./places.ts";

const Always = { run: Schema.String, at: Schema.String };

const OfALine = {
  ...Always,
  line: Schema.Number,
  kind: Schema.Literals(CLEARED),
  name: Schema.String,
};

const Back = Schema.NullOr(Schema.Number);

const Step = Schema.Union([
  Schema.Struct({
    ...Always,
    step: Schema.Literal("started"),
    list: Schema.String,
    free: Back,
  }),
  Schema.Struct({
    ...OfALine,
    step: Schema.Literal("moving"),
    target: Target,
    aside: Schema.NullOr(Schema.String),
    again: Schema.NullOr(Schema.String),
    back: Back,
  }),
  Schema.Struct({ ...OfALine, step: Schema.Literal("clearing") }),
  Schema.Struct({ ...OfALine, step: Schema.Literal("cleared"), back: Back }),
  Schema.Struct({
    ...OfALine,
    step: Schema.Literals(["stayed", "left"]),
    why: Schema.Literals(REASONS),
  }),
  Schema.Struct({ ...Always, step: Schema.Literal("ended"), free: Back }),
]);

/**
 * A line of the record, written before the step it names. `aside` is where the thing stands while it
 * goes, and `again` the command that brings a worktree back.
 */
export type Step = typeof Step.Type;

export type Moving = Extract<Step, { readonly step: "moving" }>;

const Written = Schema.fromJsonString(Step);

const encoded = Schema.encodeSync(Written);

const recordFile = ({ own }: Places) => path.join(own, "record.jsonl");

const textIn = (places: Places) =>
  orNull(() => readFileSync(recordFile(places), "utf-8")) ?? "";

/** The steps of the record, oldest first. A line that was cut short, as by a loss of power, is left out. */
export const stepsIn = (places: Places) =>
  textIn(places)
    .split("\n")
    .flatMap((line) =>
      Option.toArray(Schema.decodeUnknownOption(Written)(line))
    );

const endsWhole = (file: FileSystem.File) =>
  Effect.gen(function* () {
    const { size } = yield* file.stat;

    if (size === 0n) {
      return true;
    }

    yield* file.seek(size - 1n, "start");
    const last = Option.getOrNull(yield* file.readAlloc(1));

    return last?.[0] === "\n".codePointAt(0);
  });

/** Writes a step down, for good, and says whether it could: a full disk takes none. */
export const write = (places: Places, step: Step) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const file = yield* fs.open(recordFile(places), {
      flag: "a+",
      mode: 0o600,
    });

    const start = (yield* endsWhole(file)) ? "" : "\n";
    yield* file.writeAll(Buffer.from(`${start}${encoded(step)}\n`));
    yield* file.sync;

    return true;
  }).pipe(
    Effect.scoped,
    Effect.orElseSucceed(() => false)
  );

export const isoNow = Effect.map(DateTime.now, DateTime.formatIso);

/** The command that makes a worktree again, on the branch it had. */
export const againFor = ({ branch, common, head, path: dir }: WorktreeTarget) =>
  [
    `git -C ${shellQuote(mainOf(common) ?? common)} worktree add`,
    ...(branch === null ? ["--detach"] : []),
    shellQuote(dir),
    shellQuote(branch ?? head),
  ].join(" ");

const DONE: ReadonlySet<Step["step"]> = new Set(["cleared", "stayed"]);

const idOf = ({ line, run }: { readonly line: number; readonly run: string }) =>
  `${run} ${line}`;

/** What a run began to move and never got to the end of, and whether it had begun to clear it. */
export const unfinishedIn = (steps: readonly Step[]) => {
  const open = new Map<string, { moving: Moving; isClearing: boolean }>();

  for (const step of steps) {
    if ("line" in step) {
      const id = idOf(step);
      const known = open.get(id);

      if (step.step === "moving") {
        open.set(id, { moving: step, isClearing: false });
      } else if (DONE.has(step.step)) {
        open.delete(id);
      } else if (known !== undefined && step.step === "clearing") {
        open.set(id, { ...known, isClearing: true });
      }
    }
  }

  return [...open.values()];
};

const KEPT_STEPS = 1000;

/** Keeps the newest steps, and each older one of what is not at its end yet. */
export const tidy = (places: Places) => {
  const steps = stepsIn(places);

  if (steps.length <= KEPT_STEPS) {
    return Effect.void;
  }

  const open = new Set(unfinishedIn(steps).map(({ moving }) => idOf(moving)));

  return writeWhole(
    recordFile(places),
    steps
      .filter(
        (step, i) =>
          i >= steps.length - KEPT_STEPS ||
          ("line" in step && open.has(idOf(step)))
      )
      .map((step) => `${encoded(step)}\n`)
      .join(""),
    Option.some(0o600)
  ).pipe(Effect.ignore);
};

/** How one line ended: why it stayed, or null when it went, and the bytes that came back with it. */
export interface Ended extends Pick<Line, "kind" | "name"> {
  readonly why: Reason | null;
  readonly back: number | null;
}

const wentIn = (all: readonly Ended[]) =>
  CLEARED.flatMap((kind) => {
    const went = all.filter((each) => each.kind === kind && each.why === null);

    return went.length === 0
      ? []
      : [
          {
            kind,
            count: went.length,
            back: went.every(({ back }) => back === null)
              ? null
              : went.reduce((sum, { back }) => sum + (back ?? 0), 0),
          },
        ];
  });

/** What a run came to, as a hub gets it. */
export const endOf = (run: string, at: string, all: readonly Ended[]) => {
  const went = wentIn(all);

  const stayed = all.flatMap(({ kind, name, why }) =>
    why === null ? [] : [{ kind, why, name: cutTo(name) }]
  );

  return {
    at,
    run,
    went,
    back: went.reduce((sum, { back }) => sum + (back ?? 0), 0),
    stayed: stayed.slice(0, NAMED_STAYED),
    stayedCount: stayed.length,
  } satisfies Storage["last"];
};

const endedIn = (step: Step) => {
  if (step.step === "cleared") {
    const { back, kind, name } = step;

    return { back, kind, name, why: null } satisfies Ended;
  }

  if (step.step === "stayed" || step.step === "left") {
    const { kind, name, why } = step;

    return { kind, name, why, back: null } satisfies Ended;
  }

  return null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The kinds that went within a day of `now`. */
export const clearedLately = (steps: readonly Step[], now: string) =>
  new Set(
    steps.flatMap((step) =>
      step.step === "cleared" && Date.parse(now) - Date.parse(step.at) < DAY_MS
        ? [step.kind]
        : []
    )
  );

/** How the newest run of the record ended, also when it was stopped on the way. */
export const lastIn = (steps: readonly Step[]) => {
  const run = steps.findLast(({ step }) => step === "started")?.run;
  const own = steps.filter((step) => step.run === run);
  const at = own.at(-1)?.at;

  if (run === undefined || at === undefined) {
    return null;
  }

  const endings = new Map(
    own.flatMap((step) => {
      const ended = endedIn(step);

      return "line" in step && ended !== null ? [[step.line, ended]] : [];
    })
  );

  return endOf(run, at, [...endings.values()]);
};
