/**
 * The hero plays one short story on a loop: a command is typed, the machine its blueprint
 * describes is made, that machine drops into the hub's list, and its first readings come in. The
 * page's HTML shows the end of it, so the loop starts there and rests on it before the story
 * begins, and nothing on the page changes when script arrives.
 */
export type Phase =
  | "before"
  | "typing"
  | "making"
  | "made"
  | "joined"
  | "finished";

/** The phase the page is drawn at, and the one a person who asks for less motion keeps. */
export const RESTING: Phase = "finished";

const SCRIPT: readonly { at: number; phase: Phase }[] = [
  { at: 0, phase: "finished" },
  { at: 3400, phase: "before" },
  { at: 4600, phase: "typing" },
  { at: 6800, phase: "making" },
  { at: 8600, phase: "made" },
  { at: 10_400, phase: "joined" },
];

/** How long one loop lasts. The machine that joins at 10.4 s has its readings as the next begins. */
export const LOOP_MS = 11_600;

/** Where the story stands at a time into its loop. */
export const phaseAt = (elapsed: number) => {
  const into = ((elapsed % LOOP_MS) + LOOP_MS) % LOOP_MS;

  return SCRIPT.findLast(({ at }) => at <= into)?.phase ?? RESTING;
};

const ORDER: readonly Phase[] = [
  "before",
  "typing",
  "making",
  "made",
  "joined",
  "finished",
];

/** True once the story has reached `phase`. */
export const reached = (now: Phase, phase: Phase) =>
  ORDER.indexOf(now) >= ORDER.indexOf(phase);
