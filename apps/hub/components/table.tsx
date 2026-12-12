"use client";

import { useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { AppMarks } from "@/components/apps";
import { BrandMark } from "@/components/brand";
import { MissingBadge } from "@/components/drift";
import { Badge, StateText, Unknown } from "@/components/frame";
import { ChevronIcon, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { FlushTable } from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { ChartPeek, Clipped, MetricPeek } from "@/components/popover";
import { MiniDays } from "@/components/strip";
import { Fill } from "@/components/vitals";
import { appsWithT3Of } from "@/lib/apps";
import type { Item } from "@/lib/attention";
import { systemBrand } from "@/lib/brands";
import { LEVEL_WORD } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { vitalReadout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import {
  COLUMNS,
  machineLabel,
  rowAfter,
  sortLabel,
  sortRows,
  tailnetName,
  usageOf,
} from "@/lib/table";
import type { Row, Sort, SortKey } from "@/lib/table";
import { dayReadouts, percentText } from "@/lib/uptime";

type ColumnKey = (typeof COLUMNS)[number]["key"];

const Usage = ({
  machine,
  usage,
}: {
  machine: Machine;
  usage: "cpu" | "disk" | "memory";
}) => {
  const { vitals } = machine;
  const reading = vitals === null ? null : usageOf(vitals, usage);

  if (vitals === null || reading === null) {
    return <Unknown />;
  }

  const { fill, level } = reading.meter;
  const word = LEVEL_WORD[level];

  return (
    <MetricPeek
      className="inline-flex items-center gap-1.5"
      focusable={false}
      readout={vitalReadout(reading.meter, vitals)}
    >
      <span
        aria-hidden="true"
        className="bg-rule h-1 w-9 shrink-0 overflow-hidden rounded-xs"
      >
        <Fill className="rounded-xs" fill={fill} level={level} />
      </span>
      <span>
        <span className={level === "high" ? "text-destructive" : ""}>
          {reading.used}
        </span>
        {reading.total === null ? null : (
          <span className="text-muted">{` ${reading.total}`}</span>
        )}
      </span>
      {word === null ? null : <span className="sr-only">{`, ${word}`}</span>}
    </MetricPeek>
  );
};

const Platform = ({ machine }: { machine: Machine }) => {
  const brand = systemBrand(machine);

  if (brand === null) {
    return <Unknown />;
  }

  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="grid size-4 shrink-0 place-items-center"
      >
        <BrandMark brand={brand} className="size-4" />
      </span>
      {brand.name.split(" ")[0]}
    </span>
  );
};

const Days = ({ row: { month } }: { row: Row }) => {
  if (month === null) {
    return <Unknown />;
  }

  return (
    <span className="inline-flex items-center gap-2">
      <ChartPeek
        className="inline-flex items-center py-1"
        focusable={false}
        label="State over the last 30 days"
        readouts={dayReadouts(month)}
      >
        {(shown) => <MiniDays days={month.days} shown={shown} />}
      </ChartPeek>
      <span className="text-soft">
        {month.percent === null ? "Unknown" : percentText(month.percent)}
      </span>
    </span>
  );
};

const CELLS = {
  apps: ({ row: { machine } }) =>
    appsWithT3Of(machine).length === 0 ? (
      <Unknown />
    ) : (
      <AppMarks limit={5} machine={machine} />
    ),
  cpu: ({ row }) => <Usage machine={row.machine} usage="cpu" />,
  days: ({ row }) => <Days row={row} />,
  disk: ({ row }) => <Usage machine={row.machine} usage="disk" />,
  memory: ({ row }) => <Usage machine={row.machine} usage="memory" />,
  state: ({ now, row: { held, machine } }) => (
    <span className="flex items-center gap-2">
      <StateText held={held} machine={machine} now={now} />
    </span>
  ),
  system: ({ row: { machine } }) => <Platform machine={machine} />,
} satisfies Record<
  Exclude<ColumnKey, "name">,
  (cell: { now: number; row: Row }) => ReactNode
>;

const ICON = {
  apps: "apps",
  cpu: "cpu",
  days: "calendar",
  disk: "disk",
  memory: "memory",
  name: "machines",
  state: "live",
  system: "machine",
} satisfies Record<ColumnKey, SolidName>;

const HEAD = {
  apps: "Apps",
  cpu: "CPU",
  days: "Last 30 days",
  disk: "Disk",
  memory: "Memory",
  name: "Machine",
  state: "State",
  system: "Platform",
} satisfies Record<ColumnKey, string>;

const SortArrow = ({ direction }: { direction: Sort["direction"] }) => (
  <ChevronIcon
    className={`size-3 shrink-0 transition-transform duration-(--speed-quick) motion-reduce:transition-none ${direction === "ascending" ? "" : "rotate-180"}`}
  />
);

const PINNED =
  "bg-surface sticky left-0 z-10 transition-[background-color] duration-(--speed-quick)";

const NameCell = ({
  marked,
  mark,
  row: { machine },
  own,
}: {
  marked: boolean;
  mark: Item | null;
  own: {
    onFocus: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void;
    tabIndex: number;
  };
  row: Row;
}) => {
  const address = tailnetName(machine);

  return (
    <th className={`${PINNED} group-hover:bg-hover font-normal`} scope="row">
      <span className="flex items-center gap-2.5">
        {marked ? (
          <span className="grid w-2 shrink-0 place-items-center">
            {mark === null ? null : <SeverityMark severity={mark.severity} />}
          </span>
        ) : null}
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2">
            <PageLink
              aria-label={machineLabel(machine, mark)}
              className="text-ink outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
              data-row
              href={hrefOf({
                kind: "machine",
                name: machine.name,
                tab: "overview",
              })}
              {...own}
            >
              <Clipped className="max-w-40">{machine.name}</Clipped>
            </PageLink>
            {machine.here ? <Badge>this machine</Badge> : null}
            <MissingBadge machine={machine} {...own} />
          </span>
          {address === null ? null : (
            <Clipped className="text-muted max-w-56 font-mono text-[0.71875rem] leading-normal">
              {address}
            </Clipped>
          )}
        </span>
      </span>
    </th>
  );
};

interface MachineTableProps {
  marks: ReadonlyMap<string, Item>;
  now: number;
  onSort: (key: SortKey) => void;
  rows: readonly Row[];
  sort: Sort;
}

/**
 * The machines as ServerOS lists them, flush to the page: the name over where it answers on the
 * tailnet, its state, platform, last 30 days, CPU, memory and disk as a bar and what is used of
 * what there is, and its apps as overlapping round marks. A row is one link to the machine, which
 * arrow keys move between, and the name stays pinned as a phone scrolls the rest sideways. Each
 * column's head sorts by it.
 */
export const MachineTable = ({
  marks,
  now,
  onSort,
  rows,
  sort,
}: MachineTableProps) => {
  const sorted = sortRows(rows, sort);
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
    <FlushTable label="Machines">
      <caption className="sr-only">
        {`Sorted by ${sortLabel(sort.key)}, ${sort.direction}. Choose a column to sort by it, and a name to see that machine. Arrow keys move between machines.`}
      </caption>
      <thead>
        <tr>
          {COLUMNS.map(({ first, key }) => {
            const active = key === sort.key;

            return (
              <th
                aria-sort={active ? sort.direction : undefined}
                className={key === "name" ? PINNED : ""}
                key={key}
                scope="col"
              >
                <button
                  className="group hover:text-ink inline-flex cursor-pointer items-center gap-1.75 transition-[color] duration-(--speed-quick)"
                  onClick={() => {
                    onSort(key);
                  }}
                  type="button"
                >
                  <Solid
                    className="text-muted size-4 shrink-0"
                    name={ICON[key]}
                  />
                  {HEAD[key]}
                  <span
                    className={
                      active
                        ? "-ml-0.75"
                        : "-ml-0.75 opacity-0 transition-opacity duration-(--speed-quick) group-hover:opacity-40"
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
      <tbody ref={body}>
        {sorted.map((row) => {
          const { machine } = row;

          const own = {
            onFocus: () => {
              setCurrent(machine.name);
            },
            onKeyDown: moveFrom,
            tabIndex: machine.name === stop ? 0 : -1,
          };

          return (
            <tr
              className="group hover:bg-hover scroll-mt-16 transition-[background-color] duration-(--speed-quick)"
              id={anchorOf(machine.name)}
              key={machine.name}
            >
              {COLUMNS.map(({ key }) =>
                key === "name" ? (
                  <NameCell
                    key={key}
                    mark={marks.get(machine.name) ?? null}
                    marked={marked}
                    own={own}
                    row={row}
                  />
                ) : (
                  <td className="tabular-nums" key={key}>
                    {CELLS[key]({ now, row })}
                  </td>
                )
              )}
            </tr>
          );
        })}
      </tbody>
    </FlushTable>
  );
};
