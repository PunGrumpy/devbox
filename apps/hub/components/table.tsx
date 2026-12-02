"use client";

import { useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { AppChips } from "@/components/apps";
import { MissingBadge } from "@/components/drift";
import { Badge, StateText } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { ChartPeek, MetricPeek } from "@/components/popover";
import { MiniStrip } from "@/components/strip";
import { Fill } from "@/components/vitals";
import { appsOf } from "@/lib/apps";
import type { Item } from "@/lib/attention";
import { LEVEL_WORD, osLabel, vitalsMeters } from "@/lib/machines";
import type { Machine, VitalKey } from "@/lib/machines";
import { vitalReadout } from "@/lib/readout";
import type { Readout } from "@/lib/readout";
import { hrefOf, router } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { COLUMNS, machineLabel, rowAfter, sortRows } from "@/lib/table";
import type { Row, Sort, SortKey } from "@/lib/table";

const Unknown = () => (
  <>
    <span aria-hidden="true" className="text-soft">
      –
    </span>
    <span className="sr-only">Unknown</span>
  </>
);

const openMachine = (name: string) => () => {
  router.navigate({ kind: "machine", tab: "overview", name });
};

const RAISED = "relative z-20 inline-flex items-center";

const Usage = ({ machine, usage }: { machine: Machine; usage: VitalKey }) => {
  const { vitals } = machine;

  const meter =
    vitals === null
      ? undefined
      : vitalsMeters(vitals).find(({ key }) => key === usage);

  if (vitals === null || meter === undefined) {
    return <Unknown />;
  }

  const { fill, level, percent } = meter;
  const word = LEVEL_WORD[level];

  return (
    <MetricPeek
      className={`${RAISED} gap-2`}
      focusable={false}
      onPress={openMachine(machine.name)}
      readout={vitalReadout(meter, vitals)}
    >
      <span className={level === "high" ? "text-destructive" : ""}>
        {percent}
      </span>
      {word === null ? null : <span className="sr-only">{`, ${word}`}</span>}
      <span
        aria-hidden="true"
        className="bg-wash h-1 w-11 overflow-hidden rounded-sm"
      >
        <Fill className="rounded-sm" fill={fill} level={level} />
      </span>
    </MetricPeek>
  );
};

const CELLS = {
  apps: ({ row: { machine } }) =>
    appsOf(machine).length === 0 ? <Unknown /> : <AppChips machine={machine} />,
  disk: ({ row }) => <Usage machine={row.machine} usage="disk" />,
  load: ({ row }) => <Usage machine={row.machine} usage="load" />,
  memory: ({ row }) => <Usage machine={row.machine} usage="memory" />,
  state: ({ now, row: { machine } }) => (
    <span className="flex items-center gap-2">
      <StateText machine={machine} now={now} />
    </span>
  ),
  system: ({ row: { machine } }) => (
    <>
      {osLabel(machine)} <span className="text-soft">{machine.kind}</span>
    </>
  ),
  uptime: ({ readouts, row }) =>
    row.uptime === null ? (
      <Unknown />
    ) : (
      <>
        <ChartPeek
          className={`${RAISED} py-1`}
          focusable={false}
          label="State over the last 24 hours"
          onPress={openMachine(row.machine.name)}
          readouts={readouts}
        >
          {(shown) => <MiniStrip bars={row.strip} shown={shown} />}
        </ChartPeek>
        <span className="sr-only">{`${row.uptime}%`}</span>
      </>
    ),
  version: ({ row: { machine } }) => machine.t3?.version ?? <Unknown />,
} satisfies Record<
  Exclude<SortKey, "name">,
  (cell: { now: number; readouts: readonly Readout[]; row: Row }) => ReactNode
>;

const HIDDEN_BELOW = {
  apps: "max-side:hidden",
  disk: "max-side:hidden",
  load: "max-side:hidden",
  memory: "max-side:hidden",
  name: "",
  state: "",
  system: "@max-7xl:hidden",
  uptime: "max-side:hidden",
  version: "max-side:hidden",
} satisfies Record<SortKey, string>;

const hiddenBelow = (key: SortKey) => HIDDEN_BELOW[key];

const SortArrow = ({ direction }: { direction: Sort["direction"] }) => (
  <svg
    aria-hidden="true"
    className={`size-3 shrink-0 transition-transform duration-100 motion-reduce:transition-none ${direction === "ascending" ? "" : "rotate-180"}`}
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
  /** What each bar of a machine's uptime strip says in its popover, by machine name. */
  barReadouts: ReadonlyMap<string, readonly Readout[]>;
  marks: ReadonlyMap<string, Item>;
  now: number;
  onSort: (key: SortKey) => void;
  rows: readonly Row[];
  sort: Sort;
}

export const MachineTable = ({
  barReadouts,
  marks,
  now,
  onSort,
  rows,
  sort,
}: MachineTableProps) => {
  const sorted = sortRows(rows, sort);
  const by = COLUMNS.find(({ key }) => key === sort.key)?.label ?? "";
  const body = useRef<HTMLTableSectionElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const marked = rows.some(({ machine }) => marks.has(machine.name));

  const stop = sorted.some(({ machine }) => machine.name === current)
    ? current
    : (sorted[0]?.machine.name ?? null);

  const moveFrom = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const links = [
      ...(body.current?.querySelectorAll<HTMLAnchorElement>("a[data-row]") ??
        []),
    ];

    const row = event.currentTarget.closest("tr");

    const next = rowAfter(
      event.key,
      links.findIndex((link) => link.closest("tr") === row),
      links.length
    );

    if (next !== null) {
      event.preventDefault();
      links[next]?.focus();
    }
  };

  return (
    <div className="@container relative overflow-x-auto overscroll-x-contain">
      <table className="machine-table w-full border-collapse">
        <caption className="sr-only">
          {`Machines, sorted by ${by}, ${sort.direction}. Choose a column to sort by it, and a name to see that machine. Arrow keys move between machines.`}
        </caption>
        <thead>
          <tr>
            {COLUMNS.map(({ end, first, key, label }) => {
              const active = key === sort.key;

              return (
                <th
                  aria-sort={active ? sort.direction : undefined}
                  className={`first:bg-surface font-normal first:sticky first:left-0 first:z-10 ${end ? "text-right" : "text-left"} ${hiddenBelow(key)}`}
                  key={key}
                  scope="col"
                >
                  <button
                    className="group hover:text-ink relative cursor-pointer transition-[color] duration-100"
                    onClick={() => {
                      onSort(key);
                    }}
                    type="button"
                  >
                    {label}
                    <span
                      className={`absolute top-1/2 -translate-y-1/2 ${end ? "right-full mr-0.5" : "left-full ml-0.5"} ${active ? "" : "opacity-0 transition-opacity duration-100 group-hover:opacity-40"}`}
                    >
                      <SortArrow direction={active ? sort.direction : first} />
                    </span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody ref={body}>
          {sorted.map((row) => {
            const { machine } = row;
            const mark = marks.get(machine.name);

            const own = {
              onFocus: () => {
                setCurrent(machine.name);
              },
              onKeyDown: moveFrom,
              tabIndex: machine.name === stop ? 0 : -1,
            };

            return (
              <tr
                className="group hover:bg-hover scroll-mt-16 transition-[background-color] duration-100"
                id={anchorOf(machine.name)}
                key={machine.name}
              >
                {COLUMNS.map(({ end, key }) =>
                  key === "name" ? (
                    <th
                      className="bg-surface group-hover:bg-hover sticky left-0 z-10 text-left font-normal transition-[background-color] duration-100 [&>a+a]:ml-2"
                      key={key}
                      scope="row"
                    >
                      <a
                        aria-label={machineLabel(machine, mark ?? null)}
                        data-row
                        className="text-ink inline-flex items-center gap-2 text-left outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
                        href={hrefOf({
                          kind: "machine",
                          name: machine.name,
                          tab: "overview",
                        })}
                        {...own}
                      >
                        {marked ? (
                          <span className="grid w-2 place-items-center">
                            {mark === undefined ? null : (
                              <SeverityMark severity={mark.severity} />
                            )}
                          </span>
                        ) : null}
                        <span className="max-w-36 truncate">
                          {machine.name}
                        </span>
                        {machine.here ? <Badge>this machine</Badge> : null}
                      </a>
                      <MissingBadge machine={machine} {...own} />
                    </th>
                  ) : (
                    <td
                      className={`tabular-nums ${end ? "text-right" : ""} ${hiddenBelow(key)}`}
                      key={key}
                    >
                      {CELLS[key]({
                        now,
                        row,
                        readouts: barReadouts.get(machine.name) ?? [],
                      })}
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
