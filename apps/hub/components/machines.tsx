"use client";

import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Choice, PANEL, Section } from "@/components/frame";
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
  /** What sits at the left of the list's head in place of a shown title, such as the links that filter it. */
  filter?: ReactNode;
  hubKey: string | null;
  latest: string | null;
  marks: ReadonlyMap<string, Item>;
  /** What follows the list's title in its head, such as how many machines are in each state. */
  note?: ReactNode;
  now: number;
  onSort: (sort: Sort) => void;
  rows: readonly Row[];
  sort: Sort;
  /** The list's name, `Machines` unless given, which also names the section for assistive tech. */
  title?: string;
  /** Whether the title shows, as it does unless the top bar already names the list. */
  titleShown?: boolean;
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
  note,
  now,
  onSort,
  rows,
  sort,
  title = "Machines",
  titleShown = true,
  view,
  wide,
}: MachinesLayoutProps) => {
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
    <Section
      controls={
        wide && rows.length > 0 ? (
          <Choice
            className="text-[0.8125rem]"
            label="View"
            onChoose={(chosen) => {
              viewPreference.choose(chosen);
            }}
            options={VIEWS}
            value={view}
          />
        ) : undefined
      }
      note={filter ?? note}
      title={title}
      titleShown={titleShown}
    >
      <div className={`${PANEL} overflow-hidden`}>{body()}</div>
    </Section>
  );
};

/** The machine list, laid out for the screen it is on and the view the person chose. */
export const MachinesPanel = (props: MachinesPanelProps) => {
  const view = useSyncExternalStore(
    viewPreference.subscribe,
    viewPreference.get,
    viewPreference.getServer
  );

  const wide = useSyncExternalStore(
    wideScreen.subscribe,
    wideScreen.getWide,
    wideScreen.getServerWide
  );

  return <MachinesLayout {...props} view={view} wide={wide} />;
};
