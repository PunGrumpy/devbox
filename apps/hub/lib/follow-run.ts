import {
  appendChunk,
  EMPTY_LOG,
  missedRead,
  outcomeOf,
  pollDelay,
  requestLog,
} from "@/lib/install";
import type { Log } from "@/lib/install";

/** How a run ended, with all it printed. */
export interface RunEnd {
  readonly code: number | null;
  readonly log: Log;
  readonly ok: boolean;
}

interface FollowRun {
  readonly machine: string;
  /** Hears that this person may no longer read the run, after which it is not followed. */
  readonly onDenied: () => void;
  readonly onEnd: (end: RunEnd) => void;
  /** Hears each read, also one that failed, which leaves the lines before it and says why in `trouble`. */
  readonly onRead: (log: Log) => void;
  readonly onSignedOut: () => void;
  readonly read?: typeof requestLog;
  /** The least time between two reads, for a page that follows many runs. */
  readonly restMs?: () => number;
  readonly run: string;
}

/**
 * Follows a run on a machine to its end, however long the machine is away meanwhile, and stops when
 * the function it returns is called. A page nobody looks at asks for nothing.
 */
export const followRun = ({
  machine,
  onDenied,
  onEnd,
  onRead,
  onSignedOut,
  read = requestLog,
  restMs = () => 0,
  run,
}: FollowRun) => {
  let live = true;
  let log = EMPTY_LOG;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ask = async () => {
    const answer = await read({ installer: machine, run }, log.next);

    if (!live) {
      return;
    }

    if (!answer.ok && answer.signedOut) {
      onSignedOut();

      return;
    }

    if ("denied" in answer) {
      onDenied();

      return;
    }

    log = answer.ok
      ? appendChunk(log, answer.chunk)
      : missedRead(log, answer.message);
    onRead(log);

    const outcome = answer.ok ? outcomeOf(answer.chunk) : "running";

    if (answer.ok && outcome !== "running") {
      onEnd({ log, code: answer.chunk.code, ok: outcome === "ok" });
    } else {
      rest();
    }
  };

  const rest = () => {
    timer = setTimeout(
      () => {
        if (globalThis.document?.hidden) {
          rest();
        } else {
          void ask();
        }
      },
      Math.max(pollDelay(log), restMs())
    );
  };

  void ask();

  return () => {
    live = false;
    clearTimeout(timer);
  };
};
