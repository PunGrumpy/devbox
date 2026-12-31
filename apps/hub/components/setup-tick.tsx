"use client";

import type { ReactNode } from "react";

import { ThingMark, ThingName } from "@/components/setup-things";
import { Ticked } from "@/components/ticked";
import type { Stop } from "@/lib/one-stop";

import type { Thing } from "../../../packages/machine/src/setup";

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
