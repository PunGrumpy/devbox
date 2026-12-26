"use client";

import { useState } from "react";
import type { PropsWithChildren } from "react";

/**
 * A small piece of the hub or a terminal, drawn in a feature card and cropped by its edge. It
 * carries `data-mock`, so the machine-state colours resolve inside it and nowhere else.
 */
export const Panel = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <div
    className={`bg-page rounded-panel border-line border ${className}`}
    data-mock
  >
    {children}
  </div>
);

export const Chip = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <span
    className={`rounded-chip border-line text-fg inline-flex h-7 items-center gap-2 border px-2 text-sm whitespace-nowrap ${className}`}
  >
    {children}
  </span>
);

const DOTS = {
  bad: "bg-(--state-bad)",
  busy: "bg-muted animate-[working_1200ms_ease-in-out_infinite]",
  ok: "bg-(--state-ok)",
  warn: "bg-(--state-warn)",
} as const;

export type State = keyof typeof DOTS;

export const Dot = ({ state }: { state: State }) => (
  <span
    aria-hidden="true"
    className={`inline-block size-2 shrink-0 rounded-full transition-colors duration-200 ${DOTS[state]}`}
  />
);

interface TickProps {
  /** Whether what it stands for is under way. */
  busy?: boolean;
  on: boolean;
}

/** A tick box as the hub's Workspace draws one. */
export const Tick = ({ busy = false, on }: TickProps) => (
  <span
    aria-hidden="true"
    className={`grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors duration-200 ${on ? "bg-fg border-fg text-page" : ""} ${busy ? "border-fg animate-[working_1200ms_ease-in-out_infinite]" : ""} ${on || busy ? "" : "border-muted"}`}
  >
    <svg
      aria-hidden="true"
      className={`size-3 transition-opacity duration-200 ${on ? "" : "opacity-0"}`}
      fill="none"
      viewBox="0 0 12 12"
    >
      <path
        d="m2.5 6.2 2.3 2.3 4.7-5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  </span>
);

/** Words that change in place: the old ones leave as the new ones rise. The first ones stand still. */
export const Swap = ({ children }: { children: string }) => {
  const [words, setWords] = useState<{
    now: string;
    was: string | null;
  }>({ now: children, was: null });

  const { now, was } = words;

  if (now !== children) {
    setWords({ now: children, was: now });
  }

  return (
    <span className="inline-grid *:col-start-1 *:row-start-1">
      {was === null ? null : (
        <span
          aria-hidden="true"
          className="animate-[leave_200ms_ease-out_both]"
          key={`${was} left`}
          onAnimationEnd={() => {
            setWords({ now, was: null });
          }}
        >
          {was}
        </span>
      )}
      <span
        className={
          was === null ? "" : "animate-[rise_360ms_var(--ease-rise)_both]"
        }
        key={now}
      >
        {now}
      </span>
    </span>
  );
};
