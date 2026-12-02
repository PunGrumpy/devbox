"use client";

import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { PANEL } from "@/components/frame";
import { MachineCard } from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { MachineRows } from "@/components/rows";
import { MachineTable } from "@/components/table";
import type { Severity } from "@/lib/attention";
import type { Cloudflare } from "@/lib/machines";
import { nextSort, sortRows } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";
import { viewPreference, VIEWS, wideScreen } from "@/lib/view";

export type Day = Omit<MachineDetailProps, "machine" | "now">;

interface MachinesPanelProps {
  cloudflare: Cloudflare | null;
  days: ReadonlyMap<string, Day>;
  empty: ReactNode;
  /** What takes the place of the panel's title, such as the links that filter the list. */
  filter?: ReactNode;
  hubKey: string | null;
  latest: string | null;
  marks: ReadonlyMap<string, Severity>;
  now: number;
  onSort: (sort: Sort) => void;
  rows: readonly Row[];
  sort: Sort;
}

export const MachinesPanel = ({
  cloudflare,
  days,
  empty,
  filter,
  hubKey,
  latest,
  marks,
  now,
  onSort,
  rows,
  sort,
}: MachinesPanelProps) => {
  const view = useSyncExternalStore(
    viewPreference.subscribe,
    viewPreference.getView,
    viewPreference.getServerView
  );

  const wide = useSyncExternalStore(
    wideScreen.subscribe,
    wideScreen.getWide,
    wideScreen.getServerWide
  );

  const body = () => {
    if (rows.length === 0) {
      return (
        <div className="text-soft text-nav flex flex-col items-start gap-3 px-3.5 py-6">
          {empty}
        </div>
      );
    }

    if (!wide) {
      return (
        <MachineRows marks={marks} now={now} rows={sortRows(rows, sort)} />
      );
    }

    if (view === "table") {
      return (
        <MachineTable
          marks={marks}
          now={now}
          onSort={(key) => {
            onSort(nextSort(sort, key));
          }}
          rows={rows}
          sort={sort}
        />
      );
    }

    return (
      <ul className="docs:grid-cols-2 grid gap-x-4 px-3.5 pb-4">
        {sortRows(rows, sort).map(({ machine }) => {
          const day = days.get(machine.name);

          return day === undefined ? null : (
            <MachineCard
              {...day}
              cloudflare={cloudflare}
              hubKey={hubKey}
              key={machine.name}
              latest={latest}
              machine={machine}
              now={now}
            />
          );
        })}
      </ul>
    );
  };

  return (
    <section className={`${PANEL} overflow-hidden`}>
      <header className="border-rule text-label flex items-center gap-3 border-b px-3.5 py-3 text-[0.8125rem]">
        {filter ?? (
          <>
            <h2>Machines</h2>
            <span className="text-soft tabular-nums">{rows.length}</span>
          </>
        )}
        {wide ? (
          <fieldset className="bg-wash ml-auto flex gap-0.5 rounded-full p-0.5">
            <legend className="sr-only">View</legend>
            {VIEWS.map(({ key, label }) => (
              <button
                aria-pressed={key === view}
                className="text-soft hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink press cursor-pointer rounded-full px-2.5 py-0.5 aria-pressed:shadow-(--shadow-search)"
                key={key}
                onClick={() => {
                  viewPreference.choose(key);
                }}
                type="button"
              >
                {label}
              </button>
            ))}
          </fieldset>
        ) : null}
      </header>
      {body()}
    </section>
  );
};
