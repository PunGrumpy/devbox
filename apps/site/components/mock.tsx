import type { PropsWithChildren } from "react";

/** A small piece of the hub or a terminal, drawn in a feature card and cropped by its edge. */
export const Panel = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <div
    className={`bg-raised shadow-panel rounded-panel border-edge border ${className}`}
  >
    {children}
  </div>
);

export const Chip = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <span
    className={`text-mock rounded-chip border-edge-strong text-fg inline-flex h-7 items-center gap-1.5 border bg-[rgb(255_255_255/0.03)] px-2.5 whitespace-nowrap ${className}`}
  >
    {children}
  </span>
);

const DOTS = {
  bad: "bg-bad",
  ok: "bg-ok",
  warn: "bg-warn",
} as const;

export type State = keyof typeof DOTS;

export const Dot = ({
  className = "",
  state,
}: {
  className?: string;
  state: State;
}) => (
  <span
    aria-hidden="true"
    className={`inline-block size-2 shrink-0 rounded-full ${DOTS[state]} ${className}`}
  />
);

/** A tick box as the hub's Setup draws one. */
export const Tick = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={`grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors duration-200 ${on ? "bg-fg border-fg text-page" : "border-ring"}`}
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
