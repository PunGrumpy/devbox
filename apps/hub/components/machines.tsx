"use client";

import type { ReactNode } from "react";

import { EmptyCard, Section } from "@/components/frame";
import type { MachineDetailProps } from "@/components/machine-card";
import { MachineTable } from "@/components/table";
import type { Item } from "@/lib/attention";
import { nextSort } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";

export type Day = Omit<MachineDetailProps, "machine" | "now">;

interface MachinesPanelProps {
  empty: ReactNode;
  marks: ReadonlyMap<string, Item>;
  /** What follows the list's title in its head, such as how many machines are in each state. */
  note?: ReactNode;
  now: number;
  onSort: (sort: Sort) => void;
  rows: readonly Row[];
  sort: Sort;
}

/**
 * The machine table under its title, or `empty` in a one-line card when there are no machines.
 * The same table shows at every width, and scrolls sideways on a phone.
 */
export const MachinesPanel = ({
  empty,
  marks,
  note,
  now,
  onSort,
  rows,
  sort,
}: MachinesPanelProps) => (
  <Section note={note} title="Machines">
    {rows.length === 0 ? (
      <EmptyCard>{empty}</EmptyCard>
    ) : (
      <MachineTable
        marks={marks}
        now={now}
        onSort={(key) => {
          onSort(nextSort(sort, key));
        }}
        rows={rows}
        sort={sort}
      />
    )}
  </Section>
);
