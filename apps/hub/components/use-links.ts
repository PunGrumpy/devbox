import { useRef, useState } from "react";

import { hub } from "@/components/has-hub";
import { askLink } from "@/lib/link-ops";
import type { LinkAsk, LinkTold } from "@/lib/link-ops";
import { toldWords } from "@/lib/link-words";
import type { PressedFor } from "@/lib/link-words";
import type { SkillWay } from "@/lib/skill-link";
import type { SkillsList } from "@/lib/skills-list";

/** What a person pressed. */
export interface Pressed extends PressedFor {
  readonly act: LinkTold["act"];
}

/** What came of a press, which stays until another changes the same or the page is left. */
export interface LinkAnswer {
  readonly isRefused: boolean;
  readonly of: PressedFor;
  readonly words: string;
}

/** Whether both are the button of one place. */
export const isSamePlace = (one: PressedFor, other: PressedFor) =>
  one.account === other.account && one.skill === other.skill;

const isEither = (one: string | null, other: string | null) =>
  one === null || other === null || one === other;

const meets = (one: PressedFor, other: PressedFor) =>
  isEither(one.account, other.account) && isEither(one.skill, other.skill);

const placeIn = (all: readonly string[], one: string | null) => {
  if (one === null) {
    return "all" as const;
  }

  const at = all.indexOf(one);

  return at === -1 ? null : [at];
};

const askIn = (
  { accounts, rev, skills }: SkillsList,
  { account, act, skill }: Pressed
) => {
  const whose = placeIn(accounts, account);

  const which = placeIn(
    skills.map(({ name }) => name),
    skill
  );

  return which === null || whose === null
    ? null
    : ({ act, accounts: whose, list: rev, skills: which } satisfies LinkAsk);
};

const saidOf = (
  { account, skill }: Pressed,
  outcome: Awaited<ReturnType<typeof askLink>>,
  names: readonly string[]
) => {
  const of = { account, skill };

  if (!outcome.ok) {
    return { of, isRefused: true, words: outcome.message } satisfies LinkAnswer;
  }

  const { value } = outcome;

  return (
    value.isOld
      ? { of, isRefused: true, words: value.message }
      : { of, isRefused: false, words: toldWords(of, value.told, names) }
  ) satisfies LinkAnswer;
};

interface LinksState {
  readonly answers: readonly LinkAnswer[];
  readonly sending: Pressed | null;
}

/**
 * The presses that link the skills of the machine `name` or take links back, one at a time, for its
 * list and the skill that is open over it. The answer waits for `refresh` to read the list again.
 */
export const useLinks = (name: string, refresh: () => Promise<void>) => {
  const isSending = useRef(false);

  const [state, setState] = useState<LinksState>({
    answers: [],
    sending: null,
  });

  const press = async (
    list: SkillsList,
    names: readonly string[],
    pressed: Pressed
  ) => {
    const asked = askIn(list, pressed);

    if (isSending.current || asked === null) {
      return;
    }

    isSending.current = true;
    setState(({ answers }) => ({ answers, sending: pressed }));

    const outcome = await askLink(hub(), name, asked);

    if (!outcome.ok && outcome.signedOut) {
      isSending.current = false;
      setState(({ answers }) => ({ answers, sending: null }));
      hub().markSignedOut();

      return;
    }

    await refresh();
    isSending.current = false;

    const said = saidOf(pressed, outcome, names);

    setState(({ answers }) => ({
      answers: [
        ...answers.filter((each) =>
          said.isRefused
            ? !isSamePlace(each.of, pressed)
            : !meets(each.of, pressed)
        ),
        said,
      ],
      sending: null,
    }));
  };

  return { ...state, press };
};

/** What the buttons of one list share. */
export interface Links extends LinksState {
  readonly can: SkillWay["can"];
  readonly onPress: (pressed: Pressed) => void;
}
