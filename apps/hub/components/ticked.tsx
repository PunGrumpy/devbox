"use client";

import type { PropsWithChildren } from "react";

import { TickMark } from "@/components/icons";
import type { Stop } from "@/lib/one-stop";

const Box = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    className={`rounded-chip grid size-4.5 shrink-0 place-items-center border transition-[background-color,border-color] duration-(--speed-quick) ${on ? "border-fg bg-fg text-page" : "border-muted bg-page"}`}
  >
    {on ? <TickMark className="size-2.5" /> : null}
  </span>
);

interface TickedProps extends PropsWithChildren {
  className: string;
  /** Whether it takes no tick now, which its words say why. */
  isOff?: boolean;
  isOn: boolean;
  onToggle: () => void;
  stop: Stop;
  /** The id of what says why it takes no tick. */
  why?: string;
}

/** A row to tick, which is a checkbox as large as the row and says what stands in it. */
export const Ticked = ({
  children,
  className,
  isOff = false,
  isOn,
  onToggle,
  stop,
  why,
}: TickedProps) => (
  <label
    className={`relative isolate flex min-w-0 items-center transition-[color,background-color,border-color,opacity] duration-(--speed-quick) ${isOff ? "opacity-50" : "hover:bg-fg/4 cursor-pointer"} ${className}`}
  >
    <input
      {...stop}
      aria-describedby={why}
      aria-disabled={isOff}
      checked={isOn}
      className="rounded-panel absolute inset-0 -z-1 appearance-none -outline-offset-2"
      onChange={() => {
        if (!isOff) {
          onToggle();
        }
      }}
      type="checkbox"
    />
    <Box on={isOn} />
    {children}
  </label>
);
