import type { MachineState } from "@devbox/machine/snapshot.ts";

const REMIND_MS = 30 * 60_000;

/**
 * What a search expects the hub to have said of a machine, worked out from its checks alone. `last`
 * is what the check before found, or null when that did not list it. `since` is when it was said to
 * be offline, or null while it is not.
 */
export interface Said {
  readonly state: MachineState;
  readonly last: MachineState | null;
  readonly since: number | null;
  readonly told: number;
}

export type News =
  | {
      readonly kind: "change";
      readonly from: MachineState;
      readonly to: MachineState;
      readonly ended: number | null;
    }
  | { readonly kind: "reminder"; readonly since: number };

/**
 * What a check at `at` that found a machine in `state` leaves said, and the news it brings: a state
 * that held for two checks, and every 30 minutes that the machine is still offline. The first check
 * says nothing.
 */
export const nextSaid = (
  before: Said | null,
  state: MachineState,
  at: number
) => {
  if (before === null) {
    const first: Said = { state, last: state, since: null, told: at };

    return { said: first, news: null };
  }

  const { since } = before;
  const said: Said = { ...before, last: state };

  if (state !== before.state && state === before.last) {
    return {
      said: {
        state,
        last: state,
        since: state === "offline" ? at : null,
        told: at,
      } satisfies Said,
      news: {
        kind: "change",
        from: before.state,
        to: state,
        ended: since,
      } satisfies News,
    };
  }

  return state === before.state &&
    since !== null &&
    at - before.told >= REMIND_MS
    ? {
        said: { ...said, told: at } satisfies Said,
        news: { since, kind: "reminder" } satisfies News,
      }
    : { said, news: null };
};
