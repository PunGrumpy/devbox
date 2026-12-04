import {
  appendChunk,
  EMPTY_LOG,
  missedRead,
  outcomeOf,
  pollDelay,
} from "@/lib/install";
import type { Log, LogChunk } from "@/lib/install";

export interface Follow {
  readonly log: Log;
  readonly phase: "reading" | "ended" | "stopped";
}

export const FOLLOW_START: Follow = { log: EMPTY_LOG, phase: "reading" };

const GIVE_UP_AFTER = 3;

type FollowEvent =
  | { readonly type: "logged"; readonly chunk: LogChunk }
  | { readonly type: "unread"; readonly message: string }
  | { readonly type: "retry" };

/** Follows one machine run's log until it ends or cannot be read. */
export const followReducer: (state: Follow, event: FollowEvent) => Follow = (
  state,
  event
) => {
  switch (event.type) {
    case "logged": {
      const log = appendChunk(state.log, event.chunk);

      return {
        log,
        phase: outcomeOf(event.chunk) === "running" ? "reading" : "ended",
      };
    }

    case "unread": {
      const log = missedRead(state.log, event.message);

      return {
        log,
        phase: log.misses >= GIVE_UP_AFTER ? "stopped" : "reading",
      };
    }

    case "retry": {
      return {
        log: { ...state.log, misses: 0, trouble: null },
        phase: "reading",
      };
    }

    default: {
      return event satisfies never;
    }
  }
};

/** How long to wait before the next read: none before the first, then as any log is polled. */
export const delayOf = ({ log }: Follow) =>
  log === EMPTY_LOG ? 0 : pollDelay(log);
