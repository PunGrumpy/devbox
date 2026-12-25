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
  ok: "bg-(--state-ok)",
  warn: "bg-(--state-warn)",
} as const;

export type State = keyof typeof DOTS;

export const Dot = ({ state }: { state: State }) => (
  <span
    aria-hidden="true"
    className={`inline-block size-2 shrink-0 rounded-full ${DOTS[state]}`}
  />
);

/** A tick box as the hub's Workspace draws one. */
export const Tick = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={`grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors duration-200 ${on ? "bg-fg border-fg text-page" : "border-muted"}`}
  >
    {on ? (
      <svg
        aria-hidden="true"
        className="size-3"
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
    ) : null}
  </span>
);
