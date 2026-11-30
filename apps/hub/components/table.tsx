"use client";

import { Fragment } from "react";
import type { ReactNode } from "react";

import { Badge, MachineDetail } from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { StateDot } from "@/components/strip";
import { osLabel, STATE_LABEL, vitalsMeters } from "@/lib/machines";
import type { Cloudflare, Machine } from "@/lib/machines";
import { anchorOf } from "@/lib/search";
import { COLUMNS, sortRows } from "@/lib/table";
import type { Row, Sort, SortKey } from "@/lib/table";

type Day = Pick<MachineDetailProps, "bars" | "day" | "latency">;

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
  cloudflare: Cloudflare | null;
  days: ReadonlyMap<string, Day>;
  hubKey: string | null;
  latest: string | null;
  now: number;
  onOpen: (name: string | null) => void;
  onSort: (key: SortKey) => void;
  open: string | null;
  rows: readonly Row[];
  sort: Sort;
}

export const MachineTable = ({
  cloudflare,
  days,
  hubKey,
  latest,
  now,
  onOpen,
  onSort,
  open,
  rows,
  sort,
}: MachineTableProps) => {
  const sorted = sortRows(rows, sort);
  const by = COLUMNS.find(({ key }) => key === sort.key)?.label ?? "";

  return (
    <div className="@container relative mt-4 overflow-x-auto overscroll-x-contain">
      <table className="text-nav w-full border-collapse">
        <caption className="sr-only">
          {`Machines, sorted by ${by}, ${sort.direction}. Choose a column to sort by it, and a name to see that machine.`}
        </caption>
        <thead>
          <tr className="border-rule border-b">
            {COLUMNS.map(({ first, key, label, numeric }) => {
              const active = key === sort.key;

              return (
                <th
                  aria-sort={active ? sort.direction : undefined}
                  className={`text-soft first:bg-paper px-2.5 py-2 font-normal whitespace-nowrap first:sticky first:left-0 first:z-10 first:pl-0 last:pr-0 ${numeric ? "text-right" : "text-left"}`}
                  key={key}
                  scope="col"
                >
                  <button
                    className={`group hover:text-ink inline-flex cursor-pointer items-center gap-1 transition-colors duration-100 ${active ? "text-ink" : ""}`}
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
            const expanded = machine.name === open;
            const day = days.get(machine.name);
            const detail = `${anchorOf(machine.name)}-detail`;

            return (
              <Fragment key={machine.name}>
                <tr
                  className="group border-rule hover:bg-hover data-open:bg-hover scroll-mt-10 border-b transition-colors duration-100"
                  data-open={expanded ? "" : undefined}
                  id={anchorOf(machine.name)}
                >
                  {COLUMNS.map(({ key, numeric }) =>
                    key === "name" ? (
                      <th
                        className="bg-paper group-hover:bg-hover group-data-open:bg-hover sticky left-0 z-10 py-2.5 pr-3 text-left font-normal whitespace-nowrap transition-colors duration-100"
                        key={key}
                        scope="row"
                      >
                        <button
                          aria-controls={expanded ? detail : undefined}
                          aria-expanded={expanded}
                          className="text-ink inline-flex cursor-pointer items-center gap-2 text-left outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
                          onClick={() => {
                            onOpen(expanded ? null : machine.name);
                          }}
                          type="button"
                        >
                          {machine.name}
                          {machine.here ? <Badge>this machine</Badge> : null}
                        </button>
                      </th>
                    ) : (
                      <td
                        className={`text-soft px-2.5 py-2.5 whitespace-nowrap tabular-nums last:pr-0 ${numeric ? "text-right" : ""}`}
                        key={key}
                      >
                        {CELLS[key](row)}
                      </td>
                    )
                  )}
                </tr>
                {expanded && day !== undefined ? (
                  <tr className="border-rule border-b" id={detail}>
                    <td className="p-0" colSpan={COLUMNS.length}>
                      <div className="text-body sticky left-0 w-[100cqw] pb-6">
                        <MachineDetail
                          {...day}
                          cloudflare={cloudflare}
                          hubKey={hubKey}
                          latest={latest}
                          machine={machine}
                          now={now}
                        />
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
