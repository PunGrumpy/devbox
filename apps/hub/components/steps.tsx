import { ChosenMark, RunMark } from "@/components/mark";
import type { StepState } from "@/lib/deploy";

const STATE_WORDS = {
  done: "Done",
  failed: "Failed here",
  now: "Now",
  skipped: "Nothing to build",
  unreached: "Not reached",
  waiting: "Waiting",
} satisfies Record<StepState, string>;

const FILL = {
  done: "bg-fg",
  failed: "bg-destructive",
  now: "bg-fg opacity-60 motion-safe:animate-[working_1.2s_ease-in-out_infinite]",
  skipped: "bg-line",
  unreached: "bg-fg scale-x-0",
  waiting: "bg-fg scale-x-0",
} satisfies Record<StepState, string>;

/** How far one step is, as a line that fills. Say it in words beside it. */
export const StepBar = ({ state }: { state: StepState }) => (
  <span
    aria-hidden="true"
    className="bg-line block h-0.5 overflow-hidden rounded-full"
  >
    <span
      className={`block h-full origin-left rounded-full transition-[scale] duration-(--speed-enter) ease-(--ease-out) motion-reduce:transition-none ${FILL[state]}`}
    />
  </span>
);

const StepMark = ({ state }: { state: StepState }) =>
  state === "failed" ? (
    <RunMark status="failed" />
  ) : (
    <ChosenMark on={state === "done"} />
  );

const FEW = 5;

const PLACES = {
  few: {
    does: "@xl:block",
    list: "@xl:auto-cols-fr @xl:grid-flow-col @xl:grid-cols-none",
    words: "@xl:flex-col",
  },
  many: {
    does: "@3xl:block",
    list: "@3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none",
    words: "@3xl:flex-col",
  },
} as const;

/** One step of something a machine does: what it is called, what it does and where it is. */
export interface StepShown {
  readonly does: string;
  readonly name: string;
  readonly state: StepState;
  /** What it says in place of the state's own word. */
  readonly word?: string;
}

interface StepItemProps {
  places: (typeof PLACES)[keyof typeof PLACES];
  step: StepShown;
}

const StepItem = ({
  places,
  step: { does, name, state, word = STATE_WORDS[state] },
}: StepItemProps) => {
  const quiet = !["done", "failed", "now"].includes(state);

  return (
    <li
      aria-current={state === "now" ? "step" : undefined}
      className="flex min-w-0 flex-col gap-2"
    >
      <StepBar state={state} />
      <span
        className={`flex items-baseline justify-between gap-x-4 gap-y-1 text-sm ${places.words}`}
      >
        <span
          className={`font-heading transition-[color] duration-(--speed-enter) ${quiet ? "text-muted" : "text-fg"}`}
        >
          {name}
        </span>
        <span
          className={`flex items-center gap-1 ${state === "failed" ? "text-fg" : "text-muted"}`}
        >
          {state === "failed" || state === "done" ? (
            <StepMark state={state} />
          ) : null}
          {word}
        </span>
      </span>
      <span className={`text-muted hidden text-xs ${places.does}`}>{does}</span>
    </li>
  );
};

/**
 * The steps something takes and where it is, or where it failed: a list where it is narrow, and side
 * by side with what each does where there is room, which more than five need more of.
 */
export const Steps = ({ steps }: { steps: readonly StepShown[] }) => {
  const places = steps.length > FEW ? PLACES.many : PLACES.few;

  return (
    <ol className={`grid grid-cols-1 gap-3 ${places.list}`}>
      {steps.map((step) => (
        <StepItem key={step.name} places={places} step={step} />
      ))}
    </ol>
  );
};
