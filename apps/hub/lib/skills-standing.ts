import { countText } from "@/lib/count";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

/** What a person can do so that the hub can name the skills of a machine, or link them. */
export type SkillsMend = "let-hub-act" | "update-devbox" | "update-devboxd";

interface Standing {
  readonly mend: SkillsMend | null;
  readonly why: string;
}

const tooOld = (name: string) =>
  ({
    mend: "update-devbox",
    why: `${name} runs an older devbox that cannot say which skills it has.`,
  }) satisfies Standing;

const whyOf = (
  state: SkillsAnswer["state"],
  { name, skills, state: at }: Machine
) => {
  if (at === "offline") {
    return { mend: null, why: `${name} is off.` } satisfies Standing;
  }

  switch (state) {
    case "current": {
      return null;
    }

    case "asking": {
      return {
        mend: null,
        why: `The hub is asking ${name} for its skills.`,
      } satisfies Standing;
    }

    case "changing": {
      return {
        mend: null,
        why: `The skills of ${name} changed while the hub read them, so it reads them again.`,
      } satisfies Standing;
    }

    case "no-answer": {
      return {
        mend: null,
        why: `${name} did not answer when the hub asked for its skills. The hub asks again by itself.`,
      } satisfies Standing;
    }

    case "unreadable": {
      return {
        mend: null,
        why: `The hub could not read the list that ${name} sent. It asks again by itself.`,
      } satisfies Standing;
    }

    case "not-allowed": {
      return {
        mend: "update-devboxd",
        why: `The devboxd on ${name} does not let the hub ask for its skills.`,
      } satisfies Standing;
    }

    case "old-devbox": {
      return tooOld(name);
    }

    case "untrusted": {
      return {
        mend: null,
        why: `${name} does not trust this hub yet, so the hub cannot ask for its skills.`,
      } satisfies Standing;
    }

    case "untold": {
      return skills === undefined
        ? tooOld(name)
        : ({
            mend: null,
            why: `The hub is asking ${name} for its skills.`,
          } satisfies Standing);
    }

    default: {
      return state satisfies never;
    }
  }
};

const COMES: ReadonlySet<SkillsAnswer["state"]> = new Set([
  "asking",
  "changing",
]);

const heldWords = ({ readAt }: SkillsList, now: number) =>
  Number.isNaN(Date.parse(readAt))
    ? "These are the ones the hub read last."
    : `These are the ones it had ${ago(readAt, now)}.`;

/**
 * Why the page does not show the skills a machine has now, and what it shows in their place, or null
 * where it shows them. A list that is on its way takes the place of the one before without a word.
 */
export const standingWords = (
  { list, state }: Pick<SkillsAnswer, "list" | "state">,
  machine: Machine,
  now: number
) => {
  const isOff = machine.state === "offline";

  if (list !== null && !isOff && COMES.has(state)) {
    return null;
  }

  const said = whyOf(state, machine);

  if (said === null) {
    return null;
  }

  const { mend, why } = said;

  if (list !== null) {
    return { mend, why, rest: heldWords(list, now) };
  }

  return {
    mend,
    why,
    rest: isOff
      ? "The hub has not read its skills, so the page cannot name them."
      : "Until then the page cannot name them.",
  };
};

/** What the page says of the skills that did not fit in the list, or null where it has them all. */
export const leftWords = (
  name: string,
  { left, skills }: Pick<SkillsList, "left" | "skills">
) =>
  left === 0
    ? null
    : `${name} has ${countText(skills.length + left)} skills, and the list holds ${countText(skills.length)}. The last ${left === 1 ? "one" : countText(left)} by name ${left === 1 ? "is" : "are"} not here.`;
