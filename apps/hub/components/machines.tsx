"use client";

import { useId, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { PANEL } from "@/components/frame";
import { MachineCard } from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { MachineRows } from "@/components/rows";
import { MachineTable } from "@/components/table";
import type { Item } from "@/lib/attention";
import type { Cloudflare } from "@/lib/machines";
import { byNeed, nextSort, sortRows } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";
import { viewPreference, VIEWS, wideScreen } from "@/lib/view";
import type { View } from "@/lib/view";

export type Day = Omit<MachineDetailProps, "machine" | "now">;

interface MachinesPanelProps {
  cloudflare: Cloudflare | null;
  days: ReadonlyMap<string, Day>;
  empty: ReactNode;
  /**
   * What takes the place of the panel's title on screen, such as the links that filter the list.
   * The title is still heard.
   */
  filter?: ReactNode;
  hubKey: string | null;
  latest: string | null;
  marks: ReadonlyMap<string, Item>;
  now: number;
  onSort: (sort: Sort) => void;
  rows: readonly Row[];
  sort: Sort;
  /** The list's name, `Machines` unless given, which also names the panel for assistive tech. */
  title?: string;
}

interface MachinesLayoutProps extends MachinesPanelProps {
  view: View;
  wide: boolean;
}

/**
 * The machine list laid out for a screen: on a narrow one, rows of two lines with the machines
 * that need the person first, whatever sort the table has; on a wide one, the table or the cards,
 * as `view` says, in the order `sort` gives.
 */
export const MachinesLayout = ({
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
  title = "Machines",
  view,
  wide,
}: MachinesLayoutProps) => {
  const heading = useId();

  const body = () => {
    if (rows.length === 0) {
      return (
        <div className="text-soft text-nav flex flex-col items-start gap-3 px-3.5 py-6">
          {empty}
        </div>
      );
    }

    if (!wide) {
      return <MachineRows marks={marks} now={now} rows={byNeed(rows, marks)} />;
    }

    if (view === "table") {
      return (
        <MachineTable
          barReadouts={
            new Map(
              [...days].map(([name, { barReadouts }]) => [name, barReadouts])
            )
          }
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
    <section aria-labelledby={heading} className={`${PANEL} overflow-hidden`}>
      <header className="border-rule text-label flex items-center gap-3 border-b px-3.5 py-3 text-[0.8125rem]">
        <h2 className={filter === undefined ? "" : "sr-only"} id={heading}>
          {title}
        </h2>
        {filter ?? (
          <span className="text-soft tabular-nums">{rows.length}</span>
        )}
        {wide && rows.length > 0 ? (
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

/** The machine list, laid out for the screen it is on and the view the person chose. */
export const MachinesPanel = (props: MachinesPanelProps) => {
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

  return <MachinesLayout {...props} view={view} wide={wide} />;
};
