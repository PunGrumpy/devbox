"use client";

import type { PropsWithChildren, ReactNode } from "react";

import { TickMark } from "@/components/icons";
import { ThingMark, ThingName } from "@/components/setup-things";
import type { Stop } from "@/lib/one-stop";

import type { Thing } from "../../../packages/machine/src/setup";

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
}

/** A row to tick, which is a checkbox as large as the row and says what stands in it. */
export const Ticked = ({
  children,
  className,
  isOff = false,
  isOn,
  onToggle,
  stop,
}: TickedProps) => (
  <label
    className={`relative isolate flex min-w-0 items-center transition-[color,background-color,border-color,opacity] duration-(--speed-quick) ${isOff ? "opacity-50" : "hover:bg-fg/4 cursor-pointer"} ${className}`}
  >
    <input
      {...stop}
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

interface TickProps {
  isOn: boolean;
  note: ReactNode;
  onToggle: () => void;
  stop: Stop;
  thing: Thing;
}

/** A thing to tick, with what comes of it at its end. */
export const TickThing = ({ isOn, note, onToggle, stop, thing }: TickProps) => (
  <Ticked
    className={`min-h-11 w-full gap-2 px-3 py-1 ${isOn ? "" : "text-muted"}`}
    isOn={isOn}
    onToggle={onToggle}
    stop={stop}
  >
    <ThingMark thing={thing} />
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <span className="min-w-0 flex-1">
        <ThingName thing={thing} />
      </span>
      {note === null ? null : (
        <span className="text-muted max-w-1/2 shrink-0 text-right text-xs leading-tight text-balance wrap-anywhere">
          {note}
        </span>
      )}
    </span>
  </Ticked>
);
