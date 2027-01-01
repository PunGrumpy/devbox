import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import type { OpOutcome } from "@/lib/ops";
import { refreshWithPage } from "@/lib/part-refresh";
import {
  requestCancel,
  requestEdit,
  requestGive,
  requestSetups,
  requestShare,
  requestStop,
} from "@/lib/setups";
import { markSignedOut } from "@/lib/store";

import type {
  GiveAnswer,
  GiveAsked,
  Setup,
  SetupAsked,
  SetupEdit,
  SetupsAnswer,
} from "../../../packages/machine/src/setup";

/** Every setup of the hub, or null before the first answer, and why the last one is missing. */
export interface SetupsState {
  readonly rows: readonly Setup[] | null;
  readonly why: string | null;
}

interface MadeSetup {
  readonly id: string;
}

/** What the hub is asked for, which a test puts its own in the place of. */
interface Requests {
  readonly cancel: (id: string, wait: string) => Promise<OpOutcome<MadeSetup>>;
  readonly edit: (id: string, edit: SetupEdit) => Promise<OpOutcome<Setup>>;
  readonly give: (
    id: string,
    asked: GiveAsked
  ) => Promise<OpOutcome<GiveAnswer>>;
  readonly list: () => Promise<OpOutcome<SetupsAnswer>>;
  readonly share: (asked: SetupAsked) => Promise<OpOutcome<MadeSetup>>;
  readonly stop: (id: string) => Promise<OpOutcome<MadeSetup>>;
}

interface OnTop {
  isPast: boolean;
  readonly setup: Setup;
}

const ASKING: SetupsState = { rows: null, why: null };

const withOnTop = (
  rows: readonly Setup[] | null,
  onTop: ReadonlyMap<string, OnTop>
) => rows?.map((row) => onTop.get(row.id)?.setup ?? row) ?? null;

/**
 * The setups of the hub as a list React can follow, asked for again while a page shows it. What the
 * hub answers to a change goes on top at once, and stays there until a list asked for after it lands
 * (`isPast`), so nothing a person did goes back for a moment. `share` answers with the new setup as
 * the hub lists it by then, or with null where the hub does not say.
 */
export const createSetupsStore = (
  { cancel, edit, give, list, share, stop }: Requests,
  onSignedOut: () => void,
  { page, pollMs = LIST_POLL_MS }: Parameters<typeof createListStore>[2] = {}
) => {
  const listeners = new Set<() => void>();
  const onTop = new Map<string, OnTop>();
  let leave: (() => void) | null = null;
  let state = ASKING;

  const heard = createListStore(
    async () => {
      const answer = await list();

      return answer.ok ? { ok: true, value: answer.value.setups } : answer;
    },
    onSignedOut,
    { page, pollMs }
  );

  const tell = () => {
    const { rows, why } = heard.getState();

    state = { rows: withOnTop(rows, onTop), why };

    for (const listener of listeners) {
      listener();
    }
  };

  const hear = () => {
    if (heard.getState().why === null) {
      for (const [id, { isPast }] of onTop) {
        if (isPast) {
          onTop.delete(id);
        }
      }
    }

    tell();
  };

  const put = async (id: string, setup: Setup) => {
    if (listeners.size === 0) {
      return;
    }

    const held: OnTop = { isPast: false, setup };

    onTop.set(id, held);
    tell();
    await heard.refresh();

    held.isPast = true;

    if (heard.getState().why === null && onTop.get(id) === held) {
      onTop.delete(id);
      tell();
    }
  };

  const listed = async (id: string) => {
    await heard.refresh();

    const shown = heard.getState().rows ?? [];
    const here = shown.find((setup) => setup.id === id);

    if (here !== undefined) {
      return here;
    }

    const answer = await list();
    const setups = answer.ok ? answer.value.setups : [];

    return setups.find((setup) => setup.id === id) ?? null;
  };

  const minded = <Value>(outcome: OpOutcome<Value>) => {
    if (!outcome.ok && outcome.signedOut) {
      onSignedOut();
    }

    return outcome;
  };

  return {
    cancel: async (id: string, wait: string) => {
      const outcome = minded(await cancel(id, wait));

      await heard.refresh();

      return outcome;
    },
    catchUp: heard.catchUp,
    edit: async (id: string, asked: SetupEdit) => {
      const outcome = minded(await edit(id, asked));

      if (outcome.ok) {
        void put(id, outcome.value);
      }

      return outcome;
    },
    getServerState: () => ASKING,
    give: async (id: string, asked: GiveAsked) => {
      const outcome = minded(await give(id, asked));

      void heard.refresh();

      return outcome;
    },
    getState: () => state,
    refresh: heard.refresh,
    share: async (asked: SetupAsked) => {
      const outcome = minded(await share(asked));

      if (!outcome.ok) {
        return outcome;
      }

      const { id } = outcome.value;

      return { ...outcome, value: { id, setup: await listed(id) } };
    },
    stop: async (id: string) => {
      const outcome = minded(await stop(id));

      if (outcome.ok) {
        await heard.refresh();
      }

      return outcome;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      leave ??= heard.subscribe(hear);

      return () => {
        listeners.delete(listener);

        if (listeners.size === 0) {
          leave?.();
          leave = null;
          onTop.clear();
          state = ASKING;
        }
      };
    },
    waitWhile: heard.waitWhile,
  };
};

export type SetupsStore = ReturnType<typeof createSetupsStore>;

export const setupsStore = createSetupsStore(
  {
    cancel: requestCancel,
    edit: requestEdit,
    give: requestGive,
    list: requestSetups,
    share: requestShare,
    stop: requestStop,
  },
  markSignedOut
);

refreshWithPage(setupsStore.refresh);
