import { exactTime } from "@/lib/activity";
import { dayOf } from "@/lib/readout";
import { manyNamed } from "@/lib/setups-lines";
import { calledOf, namesIt, standsStill } from "@/lib/setups-view";

import type { Setup, SetupWait } from "../../../packages/machine/src/setup";

/** What waits for one machine of a setup, the oldest press first. */
export const waitsFor = ({ waits }: Pick<Setup, "waits">, machine: string) =>
  waits.filter((wait) => wait.machine.toLowerCase() === machine.toLowerCase());

/** What the menu of a machine that is off calls a press for all that it lacks. */
export const GIVE_LATER = "Give it what it lacks";

const FEW = 4;

/** What a press brings, by the names the page has for it. */
export const broughtWords = (
  { things }: Pick<Setup, "things">,
  wait: Pick<SetupWait, "things">
) =>
  manyNamed(
    wait.things.map((thing) => {
      const item = things.find((each) => namesIt([each], thing));

      return item === undefined ? thing.id : calledOf(item);
    }),
    FEW
  );

/** Who pressed, when, and until which day the hub tries. */
export const pressedWords = ({ at, by, until }: SetupWait) =>
  `${by}, ${exactTime(at)}. Until ${dayOf(Date.parse(until))}`;

const SILENT = "It stopped, and said nothing.";

const troubleWords = ({ by, state, tries, trouble }: SetupWait) => {
  if (state === "going") {
    return "On the way now.";
  }

  if (state === "no-owner") {
    return `${by} is no owner any more, so the hub gives nothing of this.`;
  }

  if (state === "needs-restart") {
    return "What is left restarts T3 Code, which ends the agent sessions open in it.";
  }

  if (state === "stopped") {
    return `${trouble ?? SILENT} The hub tries no more.`;
  }

  return tries === 0 ? null : `${trouble ?? SILENT} The hub tries once more.`;
};

interface About {
  readonly isOff: boolean;
  readonly name: string;
}

/** When a machine gets what waits for it, and that no agent session ends for that. */
export const waitingWords = (
  waits: readonly SetupWait[],
  { isOff, name }: About
) => {
  if (waits.length === 0) {
    return `Nothing waits for ${name} now.`;
  }

  if (waits.every(standsStill)) {
    return `${name} gets none of this before somebody presses again.`;
  }

  const what = waits.some(standsStill) ? "what the hub still tries" : "this";

  return isOff
    ? `${name} is offline. It gets ${what} when it is back, and no agent session ends for it.`
    : `${name} gets ${what} by itself, and no agent session ends for it.`;
};

interface Pressing extends About {
  /** What the button on the machine's line says that gives it, or null without one. */
  readonly label: string | null;
  readonly mayGive: boolean;
}

const pressWords = (
  { state }: SetupWait,
  { isOff, label, mayGive, name }: Pressing
) => {
  if (!mayGive) {
    return "An owner can press for it again.";
  }

  if (isOff) {
    return state === "needs-restart"
      ? `Press for it again once ${name} is back.`
      : `Choose ${GIVE_LATER} in the menu of ${name}.`;
  }

  return label === null
    ? `Press for it again once ${name} takes something from this hub.`
    : `Press ${label} on the line of ${name}.`;
};

/**
 * How what a person pressed for goes on, or null while it only waits. It names the press that gives it
 * after all, where the hub does nothing more by itself.
 */
export const stateWords = (wait: SetupWait, pressing: Pressing) => {
  const words = troubleWords(wait);

  return words !== null && standsStill(wait)
    ? `${words} ${pressWords(wait, pressing)}`
    : words;
};
