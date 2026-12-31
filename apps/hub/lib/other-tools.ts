import type { Machine } from "@/lib/machines";
import { isListedTool } from "@/lib/recipe";

import type { ThingId } from "../../../packages/machine/src/setup";
import { MAX_OTHER_TOOLS_CHARS } from "../../../packages/machine/src/tool-id";

/** Whether a thing is a tool outside devbox's own list, which only a newer devbox takes. */
export const isOther = ({ id, kind }: ThingId) =>
  kind === "tool" && !isListedTool(id);

/** Whether a machine says that it takes a tool outside devbox's own list. */
export const takesOthers = ({ chosen }: Pick<Machine, "chosen">) =>
  chosen?.anyTool === true;

/** What decides whether a place takes one more tool outside devbox's own list. */
export interface OthersPlace {
  /** The machine that would have to take it and runs a devbox from before those, or null. */
  readonly behind: string | null;
  /** What the place was asked to get already. Its list of these tools has a bound. */
  readonly chosen: readonly ThingId[];
}

const charsOf = (things: readonly ThingId[]) => {
  let chars = 0;

  for (const thing of things) {
    chars += isOther(thing) ? thing.id.length + 1 : 0;
  }

  return chars;
};

/** Whether the machine that would have to take a thing refuses it as it is now. */
export const isRefused = (
  { behind }: Pick<OthersPlace, "behind">,
  thing: ThingId
) => behind !== null && isOther(thing);

/** Why a place does not take a thing beside what is picked, or null when it does. */
export const whyNotOther = (
  { behind, chosen }: OthersPlace,
  picked: readonly ThingId[],
  thing: ThingId
) => {
  if (isRefused({ behind }, thing)) {
    return "behind";
  }

  return isOther(thing) &&
    charsOf([...chosen, ...picked, thing]) > MAX_OTHER_TOOLS_CHARS
    ? "full"
    : null;
};

export type WhyNotOther = ReturnType<typeof whyNotOther>;
