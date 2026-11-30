"use client";

import type { ReactNode } from "react";

import { Badge } from "@/components/machine-card";
import { StateDot } from "@/components/strip";
import { osLabel, STATE_LABEL, vitalsMeters } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { COLUMNS, sortRows } from "@/lib/table";
import type { Row, Sort, SortKey } from "@/lib/table";

const Unknown = () => (
  <>
    <span aria-hidden="true" className="text-muted">
      –
    </span>
    <span className="sr-only">Unknown</span>
  </>
);

const USAGE = { disk: 2, load: 0, memory: 1 } as const;

const Usage = ({
  machine,
  usage,
}: {
  machine: Machine;
  usage: keyof typeof USAGE;
}) => {
  if (machine.vitals === null) {
    return <Unknown />;
  }

  const { fill, high, percent } = vitalsMeters(machine.vitals)[USAGE[usage]];

  return (
    <span className="inline-flex items-center gap-2">
      {percent}
      <span
        aria-hidden="true"
        className="bg-wash h-1 w-5 overflow-hidden rounded-full"
      >
        <span
          className={`block h-full rounded-full ${high ? "bg-accent" : "bg-soft"}`}
          style={{ width: `${fill}%` }}
        />
      </span>
    </span>
  );
};

const CELLS = {
  disk: ({ machine }) => <Usage machine={machine} usage="disk" />,
  latency: ({ latency }) => (latency === null ? <Unknown /> : `${latency} ms`),
  load: ({ machine }) => <Usage machine={machine} usage="load" />,
  memory: ({ machine }) => <Usage machine={machine} usage="memory" />,
  state: ({ machine }) => (
    <span className="inline-flex items-center gap-2">
      <StateDot state={machine.state} />
      {STATE_LABEL[machine.state]}
    </span>
  ),
  system: ({ machine }) => (
    <>
      {osLabel(machine)} <span className="text-muted">{machine.kind}</span>
    </>
  ),
  uptime: ({ uptime }) => (uptime === null ? <Unknown /> : `${uptime}%`),
  version: ({ machine }) => machine.t3?.version ?? <Unknown />,
} satisfies Record<Exclude<SortKey, "name">, (row: Row) => ReactNode>;

const SortArrow = ({ direction }: { direction: Sort["direction"] }) => (
  <svg
    aria-hidden="true"
    className={`size-3 shrink-0 transition-transform duration-100 ${direction === "ascending" ? "" : "rotate-180"}`}
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.5"
    viewBox="0 0 12 12"
  >
    <path d="M6 9.5v-7M3 5.5l3-3 3 3" />
  </svg>
);

interface MachineTableProps {
  onSort: (key: SortKey) => void;
  rows: readonly Row[];
  sort: Sort;
}

export const MachineTable = ({ onSort, rows, sort }: MachineTableProps) => {
  const sorted = sortRows(rows, sort);
  const by = COLUMNS.find(({ key }) => key === sort.key)?.label ?? "";

  return (
    <div className="edge squircle rounded-panel @container relative mt-4 overflow-x-auto overscroll-x-contain">
      <table className="machine-table text-nav w-full border-collapse">
        <caption className="sr-only">
          {`Machines, sorted by ${by}, ${sort.direction}. Choose a column to sort by it, and a name to see that machine.`}
        </caption>
        <thead>
          <tr>
            {COLUMNS.map(({ first, key, label, numeric }) => {
              const active = key === sort.key;

              return (
                <th
                  aria-sort={active ? sort.direction : undefined}
                  className={`first:bg-surface font-normal whitespace-nowrap first:sticky first:left-0 first:z-10 ${numeric ? "text-right" : "text-left"}`}
                  key={key}
                  scope="col"
                >
                  <button
                    className={`group hover:text-ink inline-flex cursor-pointer items-center gap-1 transition-[color] duration-100 ${active ? "text-ink" : ""}`}
                    onClick={() => {
                      onSort(key);
                    }}
                    type="button"
                  >
                    {label}
                    <span
                      className={
                        active
                          ? ""
                          : "opacity-0 transition-opacity duration-100 group-hover:opacity-40"
                      }
                    >
                      <SortArrow direction={active ? sort.direction : first} />
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const { machine } = row;

            return (
              <tr
                className="group hover:bg-hover scroll-mt-10 transition-[background-color] duration-100"
                id={anchorOf(machine.name)}
                key={machine.name}
              >
                {COLUMNS.map(({ key, numeric }) =>
                  key === "name" ? (
                    <th
                      className="bg-surface group-hover:bg-hover sticky left-0 z-10 text-left font-normal whitespace-nowrap transition-[background-color] duration-100"
                      key={key}
                      scope="row"
                    >
                      <a
                        className="text-ink inline-flex items-center gap-2 text-left outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
                        href={hrefOf({ kind: "machine", name: machine.name })}
                      >
                        {machine.name}
                        {machine.here ? <Badge>this machine</Badge> : null}
                      </a>
                    </th>
                  ) : (
                    <td
                      className={`text-soft whitespace-nowrap tabular-nums ${numeric ? "text-right" : ""}`}
                      key={key}
                    >
                      {CELLS[key](row)}
                    </td>
                  )
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
