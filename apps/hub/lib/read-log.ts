import { requestLog } from "@/lib/install";
import type { Job, LogChunk } from "@/lib/install";
import { markSignedOut } from "@/lib/store";

type LogEvent =
  | { readonly type: "logged"; readonly chunk: LogChunk }
  | { readonly type: "unread"; readonly message: string };

interface Reading {
  readonly dispatch: (event: LogEvent) => void;
  readonly from: number;
  readonly job: Pick<Job, "installer" | "run">;
  readonly waitMs: number;
}

/** Reads a run's log on after `waitMs`, and tells `dispatch` what came. Returns how to stop. */
export const readLogSoon = ({ dispatch, from, job, waitMs }: Reading) => {
  let live = true;

  const read = async () => {
    const answer = await requestLog(job, from);

    if (!live) {
      return;
    }

    if (answer.ok) {
      dispatch({ chunk: answer.chunk, type: "logged" });
    } else if (answer.signedOut) {
      markSignedOut();
    } else {
      dispatch({ message: answer.message, type: "unread" });
    }
  };

  const timer = window.setTimeout(() => {
    void read();
  }, waitMs);

  return () => {
    live = false;
    window.clearTimeout(timer);
  };
};
