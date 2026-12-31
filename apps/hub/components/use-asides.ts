import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { hub } from "@/components/has-hub";
import { askAside } from "@/lib/aside-ops";
import type { AsideTold } from "@/lib/aside-ops";
import { movedWords } from "@/lib/aside-words";
import type { AsideRow } from "@/lib/aside-words";
import type { Machine } from "@/lib/machines";
import type { SkillWay } from "@/lib/skill-link";
import { focusNear } from "@/lib/skill-spots";
import type { SkillsList } from "@/lib/skills-list";
import { repoFrom, titleOf } from "@/lib/skills-look";

/** What a person pressed: a skill to take off, or one that was taken off to put back. */
export type AsidePress =
  | { readonly act: "off"; readonly name: string }
  | ({ readonly act: "back" } & Pick<AsideRow, "goes" | "name" | "source">);

/** What came of the last press, which stays until the next one or the page is left. */
export interface AsideSaid {
  readonly act: AsideTold["act"];
  readonly isRefused: boolean;
  readonly name: string;
  readonly words: string;
}

const placeIn = ({ aside = [], skills }: SkillsList, press: AsidePress) =>
  press.act === "off"
    ? skills.findIndex(({ name }) => name === press.name)
    : aside.findIndex(
        ({ goes, name }) => name === press.name && goes === press.goes
      );

const saidOf = (
  press: AsidePress,
  outcome: Awaited<ReturnType<typeof askAside>>
) => {
  const { act, name } = press;

  if (!outcome.ok) {
    return { act, name, isRefused: true, words: outcome.message };
  }

  const { value } = outcome;
  const source = press.act === "back" ? repoFrom(press.source) : null;

  return value.isOld
    ? { act, name, isRefused: true, words: value.message }
    : {
        act,
        name,
        isRefused: false,
        words: movedWords(value.told, titleOf(name), source),
      };
};

interface AsidesState {
  /** What the machine last said of its skills when it was pressed, which it says for up to a minute after. */
  readonly before: string | null;
  /** The skills taken off here, which the machine may still say it chose until then. */
  readonly gone: ReadonlySet<string>;
  readonly said: AsideSaid | null;
  readonly sending: AsidePress | null;
}

const goneAfter = (
  gone: ReadonlySet<string>,
  { act, isRefused, name }: AsideSaid
) => {
  if (isRefused) {
    return gone;
  }

  return act === "off"
    ? new Set([...gone, name])
    : new Set([...gone].filter((each) => each !== name));
};

const revOf = ({ skills }: Pick<Machine, "skills">) => skills?.rev ?? null;

const NONE: AsidesState = {
  before: null,
  gone: new Set(),
  said: null,
  sending: null,
};

/**
 * The presses that take a skill off `machine` or put one back, one at a time. The answer waits for
 * `refresh` to read the list again, and then the focus goes to the first of the stops `near` that is
 * still in `box`. `isBehind` is whether the machine has yet to say what it has since the last press.
 */
export const useAsides = (
  machine: Pick<Machine, "name" | "skills">,
  refresh: () => Promise<void>,
  box: RefObject<HTMLElement | null>
) => {
  const isSending = useRef(false);
  const near = useRef<readonly string[] | null>(null);
  const [state, setState] = useState(NONE);
  const { name } = machine;
  const rev = revOf(machine);

  useLayoutEffect(() => {
    if (state.sending === null && near.current !== null) {
      focusNear(box.current, near.current);
      near.current = null;
    }
  }, [box, state]);

  const press = useCallback(
    async (list: SkillsList, pressed: AsidePress, stops: readonly string[]) => {
      const at = placeIn(list, pressed);

      if (isSending.current || at === -1) {
        return;
      }

      isSending.current = true;
      setState((had) => ({ ...had, sending: pressed }));

      const outcome = await askAside(hub(), name, {
        act: pressed.act,
        list: list.rev,
        at,
      });

      if (!outcome.ok && outcome.signedOut) {
        isSending.current = false;
        setState((had) => ({ ...had, sending: null }));
        hub().markSignedOut();

        return;
      }

      await refresh();
      isSending.current = false;
      near.current = stops;

      const said = saidOf(pressed, outcome) satisfies AsideSaid;

      setState(({ before, gone }) => ({
        before: said.isRefused ? before : rev,
        gone: goneAfter(gone, said),
        sending: null,
        said,
      }));
    },
    [name, refresh, rev]
  );

  const { before, gone, said, sending } = state;

  return {
    gone,
    press,
    said,
    sending,
    isBehind: before !== null && before === rev,
  };
};

/** What the buttons that take a skill off or put one back share. */
export interface Asides extends Pick<AsidesState, "said" | "sending"> {
  readonly can: SkillWay["can"];
  /** Set `near` to the stops that may take the focus after it, the best first. */
  readonly onPress: (pressed: AsidePress, near?: readonly string[]) => void;
  /** What was taken off and can be put back, the newest first. */
  readonly rows: readonly AsideRow[];
  /** What it asks before it takes the skill of that name off. */
  readonly wordsFor: (name: string) => string;
}
