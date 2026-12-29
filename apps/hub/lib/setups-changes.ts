import type { OpOutcome } from "@/lib/ops";
import { requestChanges } from "@/lib/setups";
import { markSignedOut } from "@/lib/store";
import { createTurns } from "@/lib/turns";

import type {
  Setup,
  SetupChange,
  SetupChangesAnswer,
} from "../../../packages/machine/src/setup";

/** The changes of one setup as far as the page has read them. */
export interface ChangesState {
  /** What asks for the ones that came earlier, or null when these are all. */
  readonly before: string | null;
  readonly isAsking: boolean;
  /** The newest first with no gaps, or null before the first answer. */
  readonly rows: readonly SetupChange[] | null;
  readonly why: string | null;
}

const ASKING: ChangesState = {
  before: null,
  isAsking: false,
  rows: null,
  why: null,
};

const joined = (
  held: ChangesState,
  { before, changes }: SetupChangesAnswer
) => {
  const ids = new Set(changes.map(({ id }) => id));
  const rows = held.rows ?? [];
  const meets = rows.some(({ id }) => ids.has(id));

  return meets
    ? {
        before: held.before,
        rows: [...changes, ...rows.filter(({ id }) => !ids.has(id))],
      }
    : { before, rows: changes };
};

/**
 * The changes of the setup `id` as a list React can follow. `refresh` puts the newest over the older
 * ones that `more` read, and starts over where the two do not meet. `follow` does so once the hub
 * says the setup anew.
 */
export const createChanges = (
  id: string,
  request: (
    id: string,
    before: string | null
  ) => Promise<OpOutcome<SetupChangesAnswer>> = requestChanges,
  onSignedOut: () => void = markSignedOut
) => {
  const listeners = new Set<() => void>();
  const turns = createTurns();
  let state = ASKING;
  let followed: Setup | null = null;

  const set = (next: ChangesState) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const heard = (answer: OpOutcome<SetupChangesAnswer>) => {
    if (!answer.ok && answer.signedOut) {
      onSignedOut();
    }

    return answer;
  };

  const refresh = async () => {
    const turn = turns.ask();
    const answer = heard(await request(id, null));

    if (turns.lands(turn, answer.ok)) {
      set(
        answer.ok
          ? { ...state, ...joined(state, answer.value), why: null }
          : { ...state, why: answer.message }
      );
    }
  };

  const more = async () => {
    const { before, isAsking } = state;

    if (before === null || isAsking) {
      return;
    }

    set({ ...state, isAsking: true });

    const answer = heard(await request(id, before));

    if (!answer.ok) {
      set({ ...state, isAsking: false, why: answer.message });
    } else if (state.before === before) {
      set({
        before: answer.value.before,
        isAsking: false,
        rows: [...(state.rows ?? []), ...answer.value.changes],
        why: null,
      });
    } else {
      set({ ...state, isAsking: false });
    }
  };

  return {
    more,
    refresh,
    follow: (setup: Setup) => {
      if (setup !== followed) {
        followed = setup;
        void refresh();
      }
    },
    getServerState: () => ASKING,
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};
