import type { State } from "@devbox/machine/dotfiles-here.ts";
import { visible } from "@devbox/machine/dotfiles.ts";
import { inWords, Output, plural } from "@devbox/machine/output.ts";
import type { Cell, Tone } from "@devbox/machine/output.ts";
import { Effect } from "effect";

import { listed, NO_LISTS } from "./dotfiles-lists.ts";
import type { Step } from "./dotfiles-plan.ts";
import { placeName } from "./dotfiles-settle.ts";
import type { Roots } from "./dotfiles-settle.ts";
import { diffLines } from "./line-diff.ts";
import type { DiffLine } from "./line-diff.ts";

/** A set and its version, as a person reads them. */
export const titleOf = ({
  name,
  version,
}: {
  readonly name: string;
  readonly version: number;
}) => `${visible(name)}, version ${version}`;

const changesIn = ({ text, was }: Step) =>
  diffLines(was ?? "", text ?? "").filter(({ sign }) => sign !== " ");

const counted = (step: Step) => {
  const lines = changesIn(step);
  const added = lines.filter(({ sign }) => sign === "+").length;

  return `+${added} −${lines.length - added}`;
};

const ownWords = ({ own }: Step) =>
  own === 0 ? "" : `, and your ${plural(own, "line")} stay below and win`;

const goesWords = (step: Step) => {
  if (step.text === null) {
    return step.own === 0 ? "is taken off" : `goes${ownWords(step)}`;
  }

  return `${step.was === null ? "new" : "changes"}, ${counted(step)}${ownWords(step)}`;
};

const wordsOf = (step: Step) => {
  if (step.kind === "goes") {
    return step.why === ""
      ? goesWords(step)
      : ({
          tone: "yellow",
          text: `${goesWords(step)}, but ${step.why}`,
        } satisfies Cell);
  }

  if (step.kind === "same") {
    return {
      tone: "dim",
      text: `stays as it is${ownWords(step)}`,
    } satisfies Cell;
  }

  if (step.kind === "barred") {
    return { tone: "yellow", text: `stays: ${step.why}` } satisfies Cell;
  }

  return {
    tone: "yellow",
    text:
      step.move === null
        ? `is your own, and stays unless you say so, ${counted(step)}`
        : `is your own. The set's goes first${ownWords(step)}`,
  } satisfies Cell;
};

/** Prints what a run does, one line for each file. */
export const saySteps = (roots: Roots, title: string, steps: readonly Step[]) =>
  Effect.gen(function* () {
    const out = yield* Output;
    yield* out.line(out.paint("bold", title));

    yield* out.table(
      [
        { header: "File", cell: (step) => placeName(roots, step.spot) },
        { header: "", cell: wordsOf },
      ],
      steps
    );
  });

const TONES = {
  " ": "dim",
  "+": "green",
  "-": "red",
} as const satisfies Record<DiffLine["sign"], Tone>;

const NEAR = 2;

const nearAChange = (lines: readonly DiffLine[], i: number) =>
  lines
    .slice(Math.max(0, i - NEAR), i + NEAR + 1)
    .some(({ sign }) => sign !== " ");

/** Prints the lines that change in each file, and two on each side of them. */
export const sayLines = (roots: Roots, steps: readonly Step[]) =>
  Effect.gen(function* () {
    const out = yield* Output;

    for (const step of steps) {
      const lines = diffLines(step.was ?? "", step.text ?? "");

      if (step.kind === "same" || step.kind === "barred") {
        continue;
      }

      yield* out.line();
      yield* out.line(out.paint("bold", placeName(roots, step.spot)));

      for (const [i, { sign, text }] of lines.entries()) {
        if (nearAChange(lines, i)) {
          yield* out.line(out.paint(TONES[sign], `  ${sign} ${visible(text)}`));
        } else if (i === 0 || nearAChange(lines, i - 1)) {
          yield* out.line(out.paint("dim", "    …"));
        }
      }
    }

    yield* out.line();
  });

/** Prints what a set does to the agents, tools and skills of this machine. */
export const sayLists = ({
  owed,
  unknown,
}: {
  readonly owed: State["owed"];
  readonly unknown: readonly string[];
}) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const says = [
      { words: listed(owed?.add ?? NO_LISTS), before: "Adds", after: "" },
      {
        words: listed(owed?.remove ?? NO_LISTS),
        before: "Takes off",
        after: ", which an earlier version brought",
      },
      {
        words: unknown.map(visible),
        before: "Leaves out",
        after: ", which this devbox does not know",
      },
    ];

    for (const { after, before, words } of says) {
      if (words.length > 0) {
        yield* out.line(`  ${before} ${inWords(words)}${after}`);
      }
    }
  });
