"use client";

import { useEffect, useReducer } from "react";

import { ACTION } from "@/components/frame";
import { LogView } from "@/components/log-view";
import { RoleText } from "@/components/role";
import { requestLog } from "@/lib/install";
import { useMay } from "@/lib/my-role";
import { delayOf, FOLLOW_START, followReducer } from "@/lib/run-log";
import type { Follow } from "@/lib/run-log";
import { markSignedOut } from "@/lib/store";

interface RunLogProps {
  machine: string;
  run: string;
  tail: readonly string[];
}

interface RunLogViewProps {
  follow: Follow;
  machine: string;
  onRetry: () => void;
  tail: readonly string[];
}

/** Renders a run's log, falling back to its reported tail before a read succeeds. */
export const RunLogView = ({
  follow,
  machine,
  onRetry,
  tail,
}: RunLogViewProps) => {
  const { log, phase } = follow;
  const showingTail = log.next === 0 && log.lines.length === 0;

  let shownLog = log;

  if (showingTail) {
    shownLog = {
      ...log,
      lines: tail,
      trouble: phase === "stopped" ? null : log.trouble,
    };
  } else if (phase === "stopped") {
    shownLog = { ...log, trouble: null };
  }

  return (
    <div className="flex flex-col gap-2">
      <LogView
        className="h-56"
        empty={
          phase === "stopped"
            ? "Nothing was read."
            : "Waiting for the first line…"
        }
        label="Log of the run"
        log={shownLog}
        numbered={!showingTail}
      />
      {phase === "stopped" ? (
        <p className="text-muted text-xs">
          {`Could not read the whole log from ${machine}: ${log.trouble}${showingTail && tail.length > 0 ? " These are the last lines it reported." : ""}`}
        </p>
      ) : null}
      {phase === "stopped" ? (
        <button
          className={`${ACTION} self-start`}
          onClick={onRetry}
          type="button"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
};

const FollowedLog = ({ machine, run, tail }: RunLogProps) => {
  const [follow, dispatch] = useReducer(followReducer, FOLLOW_START);
  const { log, phase } = follow;

  useEffect(() => {
    let live = true;
    let timer: number | undefined;

    const read = async () => {
      const answer = await requestLog({ installer: machine, run }, log.next);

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

    if (phase === "reading") {
      timer = window.setTimeout(() => {
        void read();
      }, delayOf(follow));
    }

    return () => {
      live = false;

      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [dispatch, follow, log.next, machine, phase, run]);

  return (
    <RunLogView
      follow={follow}
      machine={machine}
      onRetry={() => {
        dispatch({ type: "retry" });
      }}
      tail={tail}
    />
  );
};

export const RunLog = (run: RunLogProps) => {
  const may = useMay();

  return may("log") ? (
    <FollowedLog {...run} />
  ) : (
    <div className="flex flex-col gap-2">
      {run.tail.length === 0 ? null : (
        <LogView
          className="max-h-56"
          empty="Nothing was read."
          label="Last lines of the run"
          log={{ ...FOLLOW_START.log, lines: run.tail }}
          numbered={false}
        />
      )}
      <p className="text-muted text-xs">
        <RoleText ask="log" what="Reading the whole log" />
      </p>
    </div>
  );
};
