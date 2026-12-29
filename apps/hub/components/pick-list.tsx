import type { PropsWithChildren } from "react";

import { PANEL } from "@/components/frame";
import { ChosenMark } from "@/components/mark";

const BOX = `${PANEL} divide-line divide-y`;

/** Rows to choose any of, in a box that scrolls once it is long, or in full where they are the page. */
export const PickList = ({
  children,
  full = false,
}: PropsWithChildren<{ full?: boolean }>) => (
  <ul
    className={
      full ? BOX : `${BOX} max-h-64 overflow-y-auto overscroll-contain`
    }
  >
    {children}
  </ul>
);

const ROW =
  "flex min-h-10 w-full items-center gap-3 px-3 py-2 text-left text-sm";

const Words = ({ children }: PropsWithChildren) => (
  <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
    {children}
  </span>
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
      className={`${ROW} text-muted hover:text-fg aria-pressed:text-fg hover:bg-fg/4 cursor-pointer -outline-offset-2 transition-[color,background-color,opacity] duration-(--speed-quick) disabled:cursor-default disabled:opacity-50`}
      disabled={disabled}
      onClick={onToggle}
      type="button"
    >
      <ChosenMark on={on} />
      <Words>{children}</Words>
    </button>
  </li>
);

/** A row among the others that is not the person's to choose, ticked where `on` says that it is taken. */
export const Settled = ({
  children,
  on = false,
}: PropsWithChildren<{ on?: boolean }>) => (
  <li>
    <div className={`${ROW} text-muted`}>
      <ChosenMark on={on} />
      <Words>{children}</Words>
    </div>
  </li>
);
