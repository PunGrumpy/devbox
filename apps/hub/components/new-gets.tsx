"use client";

import { useRef } from "react";
import type { ReactNode } from "react";

import { Add } from "@/components/add-button";
import { hub } from "@/components/has-hub";
import { ThingChips } from "@/components/thing-chips";
import { thingsOf, ticksIn } from "@/lib/add-picks";
import type { Machine } from "@/lib/machines";
import { NOTHING, sameSpec } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";

const FEW = 8;

const KINDS = [
  { kind: "agent", label: "Agents" },
  { kind: "app", label: "Apps" },
  { kind: "tool", label: "Tools" },
  { kind: "skill", label: "Skills" },
] as const;

/** What a form starts out with, and the machine it is like. */
export interface GetsStart {
  readonly like: string | null;
  readonly spec: Spec;
}

export interface NewGetsProps {
  /** The machine that installs the new one and takes no tool from mise yet, or null. */
  behind: string | null;
  /** The line of what it gets, with the buttons at its end. */
  head: (acts: ReactNode) => ReactNode;
  /** Whether a person can change it now. Add shuts once that turns. */
  isOpen: boolean;
  machines: readonly Machine[];
  onStart: (start: GetsStart) => void;
  onTick: (tick: Tick) => void;
  spec: Spec;
  start: GetsStart;
}

/**
 * What a new machine gets, as chips by kind, each with a button that takes it out. Add finds more. It
 * lists nothing that the machine does not get.
 */
export const NewGets = ({
  behind,
  head,
  isOpen,
  machines,
  onStart,
  onTick,
  spec,
  start,
}: NewGetsProps) => {
  const { ACTION } = hub();
  const add = useRef<HTMLButtonElement>(null);
  const things = thingsOf(spec);
  const isSame = sameSpec(spec, start.spec);
  const isBare = start.like === null && sameSpec(spec, NOTHING);

  const tick = (ticks: readonly Tick[]) => {
    for (const each of ticks) {
      onTick(each);
    }
  };

  return (
    <>
      {head(
        <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
          {isBare ? null : (
            <button
              aria-disabled={isSame}
              className={ACTION}
              onClick={() => {
                if (!isSame) {
                  onStart(start);

                  if (start.like === null) {
                    add.current?.focus();
                  }
                }
              }}
              type="button"
            >
              {start.like === null ? "Take all out" : `Reset to ${start.like}`}
            </button>
          )}
          <Add buttonRef={add} key={isOpen ? "open" : "shut"}>
            {({ AddToNew }, onClose) => (
              <AddToNew
                behind={behind}
                machines={machines}
                onAdd={tick}
                onClose={onClose}
                spec={spec}
              />
            )}
          </Add>
        </div>
      )}
      {things.length === 0 ? null : (
        <dl className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-3 text-sm sm:grid-cols-[3.5rem_minmax(0,1fr)]">
          {KINDS.map(({ kind, label }) => {
            const own = things.filter((thing) => thing.kind === kind);

            return own.length === 0 ? null : (
              <div className="contents" key={kind}>
                <dt className="text-muted sm:leading-7">{label}</dt>
                <dd className="max-sm:-mt-2">
                  <ThingChips
                    few={FEW}
                    label={label}
                    onEmpty={() => {
                      add.current?.focus();
                    }}
                    onTakeOut={(thing) => {
                      tick(ticksIn([thing]));
                    }}
                    things={own}
                  />
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </>
  );
};
