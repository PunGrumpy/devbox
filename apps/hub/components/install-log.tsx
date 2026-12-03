"use client";

import { useEffect, useRef } from "react";
import type { Dispatch, PropsWithChildren } from "react";

import { ACTION } from "@/components/frame";
import { atEnd, pollDelay, requestLog } from "@/lib/install";
import type { Job, Log } from "@/lib/install";
import { hrefOf } from "@/lib/route";
import type { Progress, SheetEvent } from "@/lib/sheet";
import { markSignedOut } from "@/lib/store";

interface ReaderProps {
  dispatch: Dispatch<SheetEvent>;
  job: Job;
  log: Log;
}

const LogReader = ({ dispatch, job, log }: ReaderProps) => {
  useEffect(() => {
    let live = true;

    const read = async () => {
      const answer = await requestLog(job, log.next);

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
    }, pollDelay(log));

    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [dispatch, job, log]);

  return null;
};

const LogView = ({ log }: { log: Log }) => {
  const view = useRef<HTMLPreElement>(null);
  const following = useRef(true);

  const text = (log.live === null ? log.lines : [...log.lines, log.live]).join(
    "\n"
  );

  useEffect(() => {
    const element = view.current;

    if (element !== null && following.current && text !== "") {
      element.scrollTop = element.scrollHeight;
    }
  }, [text]);

  return (
    <div className="flex flex-col gap-1.5">
      {log.dropped > 0 ? (
        <p className="text-muted text-xs">
          {`The first ${log.dropped} lines are not shown.`}
        </p>
      ) : null}
      <pre
        aria-label="Install log"
        className="bg-wash rounded-panel text-soft h-64 overflow-auto px-3 py-2 font-mono text-[0.8125em] leading-normal wrap-anywhere whitespace-pre-wrap"
        onScroll={(event) => {
          following.current = atEnd(event.currentTarget);
        }}
        ref={view}
        role="log"
      >
        {text === "" ? "Waiting for the first line…" : text}
      </pre>
      {log.trouble === null ? null : (
        <p className="text-muted text-xs">
          {`The last read failed: ${log.trouble} Trying again.`}
        </p>
      )}
    </div>
  );
};

const InView = ({
  children,
  className,
}: PropsWithChildren<{ className: string }>) => {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div className={className} ref={box}>
      {children}
    </div>
  );
};

const headline = (phase: Progress) => {
  const { installer, name, target } = phase.job;

  switch (phase.kind) {
    case "installing": {
      return `${installer} is installing devbox on ${target} as ${name}.`;
    }

    case "waiting": {
      return phase.report === "old"
        ? `devbox is on ${name}. A machine named ${name} reported to this hub all through the install, so this page cannot tell its next report from the last.`
        : `devbox is on ${name}. Waiting for its spoke to report to this hub…`;
    }

    case "joined": {
      return `${name} reports to this hub.`;
    }

    case "failed": {
      return phase.reason;
    }

    default: {
      return phase satisfies never;
    }
  }
};

interface ProgressProps {
  dispatch: Dispatch<SheetEvent>;
  phase: Progress;
}

/** An install as it goes: what it does, its log as the hub reads it, and how it ended. */
export const InstallProgress = ({ dispatch, phase }: ProgressProps) => {
  const { name } = phase.job;
  const failed = phase.kind === "failed";

  const leads =
    phase.kind === "joined" ||
    (phase.kind === "waiting" && phase.report === "old");

  return (
    <InView className="flex flex-col gap-3">
      <p
        aria-live="polite"
        className={failed ? "text-nav text-ink" : "text-nav text-soft"}
        role={failed ? "alert" : "status"}
      >
        {headline(phase)}
      </p>
      <LogView log={phase.log} />
      {phase.kind === "installing" ? (
        <LogReader dispatch={dispatch} job={phase.job} log={phase.log} />
      ) : null}
      {phase.kind === "installing" ? null : (
        <InView className="flex items-center justify-end gap-3">
          <button
            className={ACTION}
            onClick={() => {
              dispatch({ type: "back" });
            }}
            type="button"
          >
            {failed ? "Change and try again" : "Add another machine"}
          </button>
          {leads ? (
            <a
              className="press bg-ink text-nav text-paper shrink-0 rounded-full px-4 py-1.5 hover:opacity-80"
              href={hrefOf({ kind: "machine", tab: "overview", name })}
              onClick={(event) => {
                event.currentTarget.closest("dialog")?.close();
              }}
            >
              {`Open ${name}`}
            </a>
          ) : null}
        </InView>
      )}
    </InView>
  );
};
