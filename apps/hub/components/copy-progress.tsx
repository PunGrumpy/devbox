"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { SMALL_ACTION } from "@/components/frame";
import { TickMark } from "@/components/icons";
import { Refusal, RunMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import {
  applyingStore,
  copyingStore,
  copyingTo,
  getServerCopyings,
} from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";

const FOLLOWED = { apply: applyingStore, copy: copyingStore } as const;

/** How `to` stands with a copy, or with a change to what it chose where `what` says so. */
export const useCopying = (
  to: Machine,
  what: keyof typeof FOLLOWED = "copy"
) => {
  const mayRead = useMay()("log");
  const store = FOLLOWED[what];

  const copyings = useSyncExternalStore(
    store.subscribe,
    store.getCopyings,
    getServerCopyings
  );

  const copying = copyingTo(copyings.get(to.name), to, what);

  const { line, run } =
    copying?.phase === "going" ? copying : { line: null, run: null };

  useEffect(() => {
    if (mayRead && run !== null) {
      store.join(to.name, { line, run });
    }
  }, [line, mayRead, run, store, to.name]);

  return copying;
};

const WORK = {
  copy: { called: "copy", stays: " What it added stays." },
  install: { called: "install", stays: " What it added stays." },
  removal: { called: "removal", stays: "" },
} as const;

/** What a run brings to a machine, or takes off it, as the page calls it. */
export type Work = keyof typeof WORK;

const saidOf = (
  copying: Copying,
  { name, now, work }: { name: string; now: number; work: Work }
) => {
  const { called, stays } = WORK[work];

  switch (copying.phase) {
    case "asking": {
      return `Asking ${name} to start…`;
    }

    case "going": {
      return copying.line ?? "Starting…";
    }

    case "refused": {
      return copying.message;
    }

    case "stopped": {
      const { waits, why } = copying;

      if (waits) {
        return `T3 Code on ${name} has agent sessions open, and this ${called} has to restart it.`;
      }

      const cause = why ?? `The ${called} stopped, and said nothing.`;

      return `${cause}${stays}`;
    }

    case "done": {
      return `Done there. Waiting for ${name} to say what it has now…`;
    }

    case "ended": {
      return copying.at === null
        ? `Last ${called} done.`
        : `Last ${called} done ${ago(copying.at, now)}.`;
    }

    default: {
      return copying satisfies never;
    }
  }
};

const PhaseMark = ({ phase }: Pick<Copying, "phase">) =>
  phase === "ended" ? (
    <TickMark className="mt-1 size-3 shrink-0" />
  ) : (
    <RunMark status="running" />
  );

interface ProgressProps {
  children?: ReactNode;
  copying: Copying;
  now: number;
  to: Machine;
  work?: Work;
}

/** How a run on `to` goes: its last line, or how it ended, with its log a press away. */
export const Progress = ({
  children,
  copying,
  now,
  to,
  work = "copy",
}: ProgressProps) => {
  const run = "run" in copying ? copying.run : null;
  const [opened, setOpened] = useState<string | null>(null);
  const isOpen = run !== null && opened === run;
  const said = saidOf(copying, { name: to.name, now, work });

  return (
    <div className="flex flex-col gap-3 px-4 py-3 text-sm">
      <div className="flex min-h-7 items-start gap-3">
        <span className="flex min-w-0 flex-1 items-start gap-2 pt-1">
          {copying.phase === "refused" || copying.phase === "stopped" ? (
            <Refusal>{said}</Refusal>
          ) : (
            <>
              <PhaseMark phase={copying.phase} />
              <Clipped className="text-muted">{said}</Clipped>
            </>
          )}
        </span>
        {run === null ? null : (
          <button
            aria-expanded={isOpen}
            className={SMALL_ACTION}
            onClick={() => {
              setOpened(isOpen ? null : run);
            }}
            type="button"
          >
            {isOpen ? "Hide the log" : "See the log"}
          </button>
        )}
        {children}
      </div>
      {copying.phase === "going" && copying.trouble !== null ? (
        <p className="text-muted text-xs wrap-anywhere">
          {`The hub cannot say how it goes just now: ${copying.trouble} ${to.name} goes on by itself.`}
        </p>
      ) : null}
      {isOpen ? (
        <RunLog
          key={run}
          machine={to.name}
          run={run}
          tail={to.runs?.find(({ id }) => id === run)?.tail ?? []}
        />
      ) : null}
    </div>
  );
};
