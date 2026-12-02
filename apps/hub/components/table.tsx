"use client";

import { useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { AppChips } from "@/components/apps";
import { MissingBadge } from "@/components/drift";
import { Badge, Dot } from "@/components/frame";
import { MiniStrip } from "@/components/strip";
import { Fill } from "@/components/vitals";
import { appsOf } from "@/lib/apps";
import { linePath } from "@/lib/chart";
import type { rangeOf } from "@/lib/chart";
import {
  lastSeen,
  LEVEL_WORD,
  osLabel,
  STATE_LABEL,
  vitalsMeters,
} from "@/lib/machines";
import type { Machine, VitalKey } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { COLUMNS, rowAfter, sortRows } from "@/lib/table";
import type { Row, Sort, SortKey } from "@/lib/table";

type Range = ReturnType<typeof rangeOf>;

const Unknown = () => (
  <>
    <span aria-hidden="true" className="text-soft">
      –
    </span>
    <span className="sr-only">Unknown</span>
  </>
);

const Usage = ({ machine, usage }: { machine: Machine; usage: VitalKey }) => {
  const meter =
    machine.vitals === null
      ? undefined
      : vitalsMeters(machine.vitals).find(({ key }) => key === usage);

  if (meter === undefined) {
    return <Unknown />;
  }

  const { fill, level, percent } = meter;
  const word = LEVEL_WORD[level];

  return (
    <span className="inline-flex items-center gap-2">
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
    </span>
  );
};

const SPARK = { height: 18, width: 72 };

const Spark = ({ range, row }: { range: Range; row: Row }) => {
  if (row.latency === null || range === null) {
    return <Unknown />;
  }

  return (
    <span className="flex items-center gap-2">
      <svg
        aria-hidden="true"
        className="h-4.5 w-18 overflow-visible"
        preserveAspectRatio="none"
        viewBox={`0 -1.5 ${SPARK.width} ${SPARK.height + 3}`}
      >
        <path
          className="stroke-code-property"
          d={linePath(row.hourly, { ...SPARK, ...range })}
          fill="none"
          strokeLinejoin="round"
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {`${row.latency} ms`}
    </span>
  );
};

const CELLS = {
  apps: ({ row: { machine } }) =>
    appsOf(machine).length === 0 ? <Unknown /> : <AppChips machine={machine} />,
  disk: ({ row }) => <Usage machine={row.machine} usage="disk" />,
  latency: ({ range, row }) => <Spark range={range} row={row} />,
  load: ({ row }) => <Usage machine={row.machine} usage="load" />,
  memory: ({ row }) => <Usage machine={row.machine} usage="memory" />,
  state: ({ now, row: { machine } }) => {
    const seen = lastSeen(machine, now);

    return (
      <span className="flex items-center gap-2">
        <Dot state={machine.state} />
        {STATE_LABEL[machine.state]}
        {seen === null ? null : <span className="text-soft">{seen}</span>}
      </span>
    );
  },
  system: ({ row: { machine } }) => (
    <>
      {osLabel(machine)} <span className="text-soft">{machine.kind}</span>
    </>
  ),
  uptime: ({ row }) =>
    row.uptime === null ? (
      <Unknown />
    ) : (
      <>
        <MiniStrip bars={row.strip} />
        <span className="sr-only">{`${row.uptime}%`}</span>
      </>
    ),
  version: ({ row: { machine } }) => machine.t3?.version ?? <Unknown />,
} satisfies Record<
  Exclude<SortKey, "name">,
  (cell: { now: number; range: Range; row: Row }) => ReactNode
>;

const HIDDEN_BELOW = {
  apps: "max-side:hidden",
  disk: "max-side:hidden",
  latency: "max-side:hidden",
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
  now: number;
  onSort: (key: SortKey) => void;
  range: Range;
  rows: readonly Row[];
  sort: Sort;
}

export const MachineTable = ({
  now,
  onSort,
  range,
  rows,
  sort,
}: MachineTableProps) => {
  const sorted = sortRows(rows, sort);
  const by = COLUMNS.find(({ key }) => key === sort.key)?.label ?? "";
  const body = useRef<HTMLTableSectionElement>(null);
  const [current, setCurrent] = useState<string | null>(null);

  const stop = sorted.some(({ machine }) => machine.name === current)
    ? current
    : (sorted[0]?.machine.name ?? null);

  const moveFrom = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const links = [
      ...(body.current?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? []),
    ];

    const next = rowAfter(
      event.key,
      links.indexOf(event.currentTarget),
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

            return (
              <tr
                className="group hover:bg-hover scroll-mt-16 transition-[background-color] duration-100"
                id={anchorOf(machine.name)}
                key={machine.name}
              >
                {COLUMNS.map(({ end, key }) =>
                  key === "name" ? (
                    <th
                      className="bg-surface group-hover:bg-hover sticky left-0 z-10 text-left font-normal transition-[background-color] duration-100"
                      key={key}
                      scope="row"
                    >
                      <a
                        className="text-ink inline-flex items-center gap-2 text-left outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
                        href={hrefOf({ kind: "machine", name: machine.name })}
                        onFocus={() => {
                          setCurrent(machine.name);
                        }}
                        onKeyDown={moveFrom}
                        tabIndex={machine.name === stop ? 0 : -1}
                      >
                        <span className="max-w-36 truncate">
                          {machine.name}
                        </span>
                        {machine.here ? <Badge>this machine</Badge> : null}
                        <MissingBadge machine={machine} />
                      </a>
                    </th>
                  ) : (
                    <td
                      className={`tabular-nums ${end ? "text-right" : ""} ${hiddenBelow(key)}`}
                      key={key}
                    >
                      {CELLS[key]({ now, range, row })}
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
