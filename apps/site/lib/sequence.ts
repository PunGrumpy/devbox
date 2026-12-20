/**
 * The hero's hub window plays one short story on a loop: Board is ticked under Setup, Apply sends
 * it, a run shows under Activity as running, and then finished. The page's HTML shows the finished
 * run, so the loop starts there and rests on it before the story begins, and nothing on the page
 * changes when script arrives.
 */
export type Phase = "before" | "ticked" | "running" | "finished";

/** The phase the page is drawn at, and the one a person who asks for less motion keeps. */
export const RESTING: Phase = "finished";

/** Each phase and how long after the loop starts it begins, in milliseconds. */
export const SCRIPT: readonly { at: number; phase: Phase }[] = [
  { at: 0, phase: "finished" },
  { at: 5600, phase: "before" },
  { at: 7400, phase: "ticked" },
  { at: 9000, phase: "running" },
];

/** How long one loop lasts. The run that starts at 9 s finishes as the next loop begins. */
export const LOOP_MS = 13_000;

/** Where the story stands at a time into its loop. */
export const phaseAt = (elapsed: number) => {
  const into = ((elapsed % LOOP_MS) + LOOP_MS) % LOOP_MS;

  return SCRIPT.findLast(({ at }) => at <= into)?.phase ?? RESTING;
};

const ORDER: readonly Phase[] = ["before", "ticked", "running", "finished"];

/** True once the story has reached `phase`. */
export const reached = (now: Phase, phase: Phase) =>
  ORDER.indexOf(now) >= ORDER.indexOf(phase);
