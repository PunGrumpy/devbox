import type { PropsWithChildren } from "react";

import { PANEL } from "@/components/frame";
import { ChosenMark } from "@/components/mark";

/** Rows to choose any of, in a box that scrolls once it is long. */
export const PickList = ({ children }: PropsWithChildren) => (
  <ul
    className={`${PANEL} divide-line max-h-66 divide-y overflow-y-auto overscroll-contain`}
  >
    {children}
  </ul>
);

interface PickProps extends PropsWithChildren {
  disabled?: boolean;
  on: boolean;
  onToggle: () => void;
}

export const Pick = ({
  children,
  disabled = false,
  on,
  onToggle,
}: PickProps) => (
  <li>
    <button
      aria-pressed={on}
      className="text-muted hover:text-fg aria-pressed:text-fg hover:bg-fg/4 flex min-h-10 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-sm -outline-offset-2 transition-[color,background-color,opacity] duration-(--speed-quick) disabled:cursor-default disabled:opacity-50"
      disabled={disabled}
      onClick={onToggle}
      type="button"
    >
      <ChosenMark on={on} />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
        {children}
      </span>
    </button>
  </li>
);
