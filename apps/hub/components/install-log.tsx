"use client";

import { useEffect, useRef } from "react";
import type { Dispatch, PropsWithChildren } from "react";

import { ACTION } from "@/components/frame";
import { LogView } from "@/components/log-view";
import { pollDelay } from "@/lib/install";
import type { Job, Log } from "@/lib/install";
import { readLogSoon } from "@/lib/read-log";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";
import { isLost } from "@/lib/sheet";
import type { Progress, SheetEvent } from "@/lib/sheet";

interface ReaderProps {
  dispatch: Dispatch<SheetEvent>;
  job: Job;
  log: Log;
}

const LogReader = ({ dispatch, job, log }: ReaderProps) => {
  useEffect(
    () =>
      readLogSoon({ dispatch, job, from: log.next, waitMs: pollDelay(log) }),
    [dispatch, job, log]
  );

  return null;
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

interface NextStepsProps {
  again: string;
  dispatch: Dispatch<SheetEvent>;
  /** Where the page leads next, once it can. */
  to: { readonly label: string; readonly route: Route } | null;
}

/** What the person can do once a new machine got devbox: start over, and go on to where it leads. */
export const NextSteps = ({ again, dispatch, to }: NextStepsProps) => (
  <InView className="flex items-center justify-end gap-3">
    <button
      className={ACTION}
      onClick={() => {
        dispatch({ type: "back" });
      }}
      type="button"
    >
      {again}
    </button>
    {to === null ? null : (
      <a
        className="bg-fg text-page shrink-0 rounded-full px-4 py-2 text-sm transition-[color,background-color,opacity] duration-(--speed-quick) hover:opacity-82"
        href={hrefOf(to.route)}
      >
        {to.label}
      </a>
    )}
  </InView>
);

const headline = (phase: Progress) => {
  const { installer, name, target } = phase.job;

  switch (phase.kind) {
    case "installing": {
      return isLost(phase)
        ? `This page cannot read the install’s log on ${installer}, so it cannot say how the install goes. It may still be running. Activity on ${installer}’s page shows its run.`
        : `${installer} is installing devbox on ${target} as ${name}.`;
    }

    case "waiting":
    case "joined": {
      return `devbox is on ${name}.`;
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

/**
 * An install as it goes: what it does, its log as the hub reads it, and why it failed, with a way
 * back to the fields. Whether the machine then reports is the next step's to say.
 */
export const InstallProgress = ({ dispatch, phase }: ProgressProps) => {
  const failed = phase.kind === "failed";

  return (
    <InView className="flex flex-col gap-3">
      <p
        aria-live="polite"
        className={failed ? "text-fg text-sm" : "text-muted text-sm"}
        role={failed ? "alert" : "status"}
      >
        {headline(phase)}
      </p>
      <LogView
        className="h-56"
        empty="Waiting for the first line…"
        label="Install log"
        log={phase.log}
      />
      {phase.kind === "installing" ? (
        <LogReader dispatch={dispatch} job={phase.job} log={phase.log} />
      ) : null}
      {failed ? (
        <NextSteps again="Change and try again" dispatch={dispatch} to={null} />
      ) : null}
    </InView>
  );
};
