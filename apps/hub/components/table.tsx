"use client";

import { useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, ReactNode } from "react";

import { AppMarks } from "@/components/apps";
import { SystemMark } from "@/components/brand";
import { MissingBadge } from "@/components/drift";
import { Badge, StateText, Unknown } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { FlushTable } from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { ChartPeek, Clipped, MetricPeek } from "@/components/popover";
import { MiniDays } from "@/components/strip";
import { Fill } from "@/components/vitals";
import { appsWithT3Of } from "@/lib/apps";
import { saidOf } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { systemBrand } from "@/lib/brands";
import { lastOf } from "@/lib/home";
import { ago, isTailscaleOnly, LEVEL_WORD } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { vitalReadout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { whatItIs } from "@/lib/summary";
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
      className="flex w-fit items-center gap-2"
      focusable={false}
      readout={vitalReadout(reading.meter, vitals)}
    >
      <span
        aria-hidden="true"
        className={`bg-line h-1 w-9 shrink-0 overflow-hidden rounded-xs ${NARROW_BAR}`}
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

  return (
    <span className="flex w-fit items-center gap-2">
      <SystemMark machine={machine} />
      {brand === null ? <Unknown /> : brand.name.split(" ")[0]}
    </span>
  );
};

const Days = ({ row: { month } }: { row: Row }) => {
  if (month === null) {
    return <Unknown />;
  }

  return (
    <span className="flex w-fit items-center gap-2">
      <ChartPeek
        className="flex items-center py-1"
        focusable={false}
        label="State over the last 30 days"
        readouts={dayReadouts(month)}
      >
        {(shown) => <MiniDays days={month.days} shown={shown} />}
      </ChartPeek>
      <span className="text-muted">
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
    <span className="flex w-fit items-center gap-2">
      <StateText held={held} machine={machine} now={now} />
    </span>
  ),
  system: ({ row: { machine } }) => <Platform machine={machine} />,
} satisfies Record<
  Exclude<ColumnKey, "name">,
  (cell: { now: number; row: Row }) => ReactNode
>;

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

const NARROW = {
  apps: "@max-[82rem]:hidden",
  cpu: "",
  days: "@max-[69rem]:hidden",
  disk: "",
  memory: "",
  name: "",
  state: "",
  system: "@max-[75rem]:hidden",
} satisfies Record<ColumnKey, string>;

const NARROW_BAR = "@max-[54rem]:hidden";
const NARROW_NAME = "@max-[46rem]:max-w-28";

const SortArrow = ({ direction }: { direction: Sort["direction"] }) => (
  <ChevronIcon
    className={`size-3 shrink-0 transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none ${direction === "ascending" ? "" : "rotate-180"}`}
  />
);

const PINNED =
  "bg-page sticky left-0 z-10 transition-[background-color] duration-(--speed-quick)";

const NameCell = ({
  marked,
  mark,
  row: { machine },
  own,
}: {
  marked: boolean;
  mark: Item | null;
  own: {
    onBlur: (event: FocusEvent<HTMLElement>) => void;
    onFocus: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void;
    tabIndex: number;
  };
  row: Row;
}) => {
  const address = tailnetName(machine);

  return (
    <th
      className={`${PINNED} font-normal group-hover:bg-[color-mix(in_srgb,var(--fg)_6%,var(--page))]`}
      scope="row"
    >
      <span className="flex w-fit items-center gap-3">
        {marked ? (
          <span className="grid w-2 shrink-0 place-items-center">
            {mark === null ? null : <SeverityMark severity={mark.severity} />}
          </span>
        ) : null}
        <span className="flex min-w-0 flex-col">
          <span className="flex items-center gap-2">
            <PageLink
              aria-label={machineLabel(machine, mark)}
              className="text-fg outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
              data-row
              href={hrefOf({
                kind: "machine",
                name: machine.name,
                tab: "overview",
              })}
              {...own}
            >
              <Clipped className={`max-w-40 ${NARROW_NAME}`}>
                {machine.name}
              </Clipped>
            </PageLink>
            {machine.here ? <Badge>this machine</Badge> : null}
            {isTailscaleOnly(machine) ? <Badge>Tailscale only</Badge> : null}
            <MissingBadge machine={machine} {...own} />
          </span>
          {address === null ? null : (
            <Clipped
              className={`text-muted max-w-56 font-mono text-xs leading-normal ${NARROW_NAME}`}
            >
              {address}
            </Clipped>
          )}
        </span>
      </span>
    </th>
  );
};

const PEEK_READINGS = [
  ["cpu", "CPU"],
  ["memory", "Memory"],
  ["disk", "Disk"],
] as const;

interface RowPeekProps {
  item: Item | null;
  now: number;
  row: Row;
}

const RowPeek = ({ item, now, row: { held, machine } }: RowPeekProps) => {
  const { vitals } = machine;
  const last = lastOf(machine);

  const readings =
    vitals === null || machine.state === "offline"
      ? []
      : PEEK_READINGS.flatMap(([key, label]) => {
          const percent = usageOf(vitals, key)?.meter.percent;

          return percent === undefined ? [] : [`${label} ${percent}`];
        });

  return (
    <aside
      aria-label={`Peek at ${machine.name}`}
      aria-live="polite"
      className="edge rounded-panel fixed top-20 right-6 z-30 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 p-4 text-sm leading-normal"
    >
      <div className="flex items-center gap-3">
        <SystemMark className="size-5 shrink-0" machine={machine} />
        <p className="font-heading min-w-0 flex-1 text-base">
          <Clipped>{machine.name}</Clipped>
        </p>
        <span className="text-muted flex shrink-0 items-center gap-2 text-xs tabular-nums">
          <StateText held={held} machine={machine} now={now} />
        </span>
      </div>
      <p className="text-muted text-xs wrap-anywhere">
        {whatItIs(machine, { provider: false })}
      </p>
      <p className="wrap-anywhere">
        {item === null ? "Nothing needs a look." : saidOf(item).sentence}
      </p>
      {last === null || last.kind === item?.kind ? null : (
        <p className="text-muted text-xs wrap-anywhere">
          {last.said}
          {last.at === null ? null : (
            <span className="tabular-nums">{` · ${ago(last.at, now)}`}</span>
          )}
        </p>
      )}
      {readings.length === 0 ? null : (
        <p className="text-muted text-xs tabular-nums">
          {readings.join(" · ")}
        </p>
      )}
      <p className="text-muted border-line border-t pt-3 text-xs">
        Enter opens it. Space or Esc closes this.
      </p>
    </aside>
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

  const [peeking, setPeeking] = useState(false);

  const peeked = peeking
    ? sorted.find(({ machine }) => machine.name === stop)
    : undefined;

  const moveFrom = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    if (event.key === " ") {
      event.preventDefault();
      setPeeking(!peeking);

      return;
    }

    if (event.key === "Escape" && peeking) {
      event.preventDefault();
      setPeeking(false);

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
    <>
      {peeked === undefined ? null : (
        <RowPeek
          item={marks.get(peeked.machine.name) ?? null}
          now={now}
          row={peeked}
        />
      )}
      <FlushTable label="Machines">
        <caption className="sr-only">
          {`Sorted by ${sortLabel(sort.key)}, ${sort.direction}. Choose a column to sort by it, and a name to see that machine. Arrow keys, J and K move between machines, and Space peeks at one.`}
        </caption>
        <thead>
          <tr>
            {COLUMNS.map(({ first, key }) => {
              const active = key === sort.key;

              return (
                <th
                  aria-sort={active ? sort.direction : undefined}
                  className={key === "name" ? PINNED : NARROW[key]}
                  key={key}
                  scope="col"
                >
                  <button
                    className="group hover:text-fg relative inline-flex cursor-pointer items-center gap-2 transition-[color] duration-(--speed-quick) after:absolute after:-inset-x-1 after:-inset-y-2"
                    onClick={() => {
                      onSort(key);
                    }}
                    type="button"
                  >
                    {HEAD[key]}
                    <span
                      className={
                        active
                          ? "-ml-1"
                          : "-ml-1 opacity-0 transition-opacity duration-(--speed-quick) group-hover:opacity-40"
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
        <tbody data-rests ref={body}>
          {sorted.map((row) => {
            const { machine } = row;

            const own = {
              onBlur: ({ relatedTarget }: FocusEvent<HTMLElement>) => {
                if (body.current?.contains(relatedTarget) !== true) {
                  setPeeking(false);
                }
              },
              onFocus: () => {
                setCurrent(machine.name);
              },
              onKeyDown: moveFrom,
              tabIndex: machine.name === stop ? 0 : -1,
            };

            return (
              <tr
                className="group hover:bg-fg/6 scroll-mt-16 transition-[background-color] duration-(--speed-quick)"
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
                    <td className={`tabular-nums ${NARROW[key]}`} key={key}>
                      {CELLS[key]({ now, row })}
                    </td>
                  )
                )}
              </tr>
            );
          })}
        </tbody>
      </FlushTable>
    </>
  );
};
