/**
 * The hero's hub window plays one short story on a loop: Board is ticked under Setup, Apply sends
 * it, a run shows under Activity as running, and then finished.
 */
export type Phase = "before" | "ticked" | "running" | "finished";

/** Each phase and how long after the loop starts it begins, in milliseconds. */
export const SCRIPT: readonly { at: number; phase: Phase }[] = [
  { at: 0, phase: "before" },
  { at: 1800, phase: "ticked" },
  { at: 3400, phase: "running" },
  { at: 7400, phase: "finished" },
];

/** How long one loop lasts, so the finished state rests a while before the story starts again. */
export const LOOP_MS = 13_000;

/** Where the story stands at a time into its loop. */
export const phaseAt = (elapsed: number) => {
  const into = ((elapsed % LOOP_MS) + LOOP_MS) % LOOP_MS;

  return SCRIPT.findLast(({ at }) => at <= into)?.phase ?? "before";
};

/** The phase a person who asks for less motion sees, and keeps. */
export const RESTING: Phase = "finished";

const ORDER: readonly Phase[] = ["before", "ticked", "running", "finished"];

/** True once the story has reached `phase`. */
export const reached = (now: Phase, phase: Phase) =>
  ORDER.indexOf(now) >= ORDER.indexOf(phase);
