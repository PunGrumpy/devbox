"use client";

import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, ReactNode } from "react";
import { flushSync } from "react-dom";

import { AppMarks } from "@/components/apps";
import { SystemMark } from "@/components/brand";
import { MissingBadge } from "@/components/drift";
import { Badge, StateText, Unknown } from "@/components/frame";
import { SortArrow } from "@/components/icons";
import {
  AnswerRow,
  FlushTable,
  MenuCell,
  MenuHead,
  ListRows,
  WidestRows,
} from "@/components/list";
import {
  MachineRowMenu,
  MachineRowNotice,
  useMachineControls,
} from "@/components/machine-card";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { ChartPeek, Clipped, MetricPeek } from "@/components/popover";
import { MiniDays } from "@/components/strip";
import { Fill } from "@/components/vitals";
import type { Reach } from "@/lib/actions";
import { appsWithT3Of } from "@/lib/apps";
import { saidOf } from "@/lib/attention";
import type { Item, Severity } from "@/lib/attention";
import { systemBrand } from "@/lib/brands";
import { useFilled } from "@/lib/filled";
import { lastOf } from "@/lib/home";
import {
  ago,
  isTailscaleOnly,
  lastSeen,
  LEVEL_WORD,
  osOf,
  STATE_LABEL,
} from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { leftMachine } from "@/lib/page-focus";
import { vitalReadout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { whatItIs } from "@/lib/summary";
import {
  COLUMN_HEAD,
  COLUMN_HIDES,
  COLUMNS,
  machineLabel,
  PLATFORM_BADGE,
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
  const reading = usageOf(machine, usage);

  if (vitals === null || reading === null) {
    return <Unknown />;
  }

  const { fill, level } = reading.meter;
  const word = LEVEL_WORD[level];

  return (
    <MetricPeek
      className="flex w-fit items-center gap-2"
      focusable={false}
      readout={vitalReadout(reading.meter, vitals, reading.mount)}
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
        className="flex items-center py-1 @max-[40rem]:hidden"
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

const ALREADY_SAID = 0;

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
  state: ({ age, row: { machine } }) => (
    <span className="flex w-fit items-center gap-2">
      <StateText held={age} machine={machine} now={ALREADY_SAID} />
    </span>
  ),
  system: ({ row: { machine } }) => <Platform machine={machine} />,
} satisfies Record<
  Exclude<ColumnKey, "name">,
  (cell: { age: string | null; row: Row }) => ReactNode
>;

const hasT3os = (machine: Machine) => osOf(machine)?.t3os !== undefined;

const NARROW_BAR = "@max-[54rem]:hidden";
const SNUG_NAME = "@min-[69rem]:@max-[75rem]:max-w-34";
const NARROW_NAME = "@max-[46rem]:max-w-28 @max-[40rem]:max-w-full";

const PINNED =
  "bg-page sticky left-0 z-10 @max-[40rem]:static transition-[background-color] duration-(--speed-quick)";

interface NameCellProps {
  label: string;
  machine: Machine;
  marked: boolean;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocusOf: (name: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLAnchorElement>) => void;
  severity: Severity | null;
  tabIndex: number;
}

const NameCell = ({
  label,
  machine,
  marked,
  onBlur,
  onFocusOf,
  onKeyDown,
  severity,
  tabIndex,
}: NameCellProps) => {
  const address = tailnetName(machine);

  const own = {
    onFocus: () => {
      onFocusOf(machine.name);
    },
    onBlur,
    onKeyDown,
    tabIndex,
  };

  return (
    <th
      data-narrow="name"
      className={`${PINNED} font-normal group-hover:bg-[color-mix(in_srgb,var(--fg)_6%,var(--page))]`}
      scope="row"
    >
      <span className="flex w-fit max-w-full items-center gap-3">
        {marked ? (
          <span className="grid w-2 shrink-0 place-items-center">
            {severity === null ? null : <SeverityMark severity={severity} />}
          </span>
        ) : null}
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <PageLink
              aria-label={label}
              className="text-fg min-w-0 outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
              data-row
              href={hrefOf({
                kind: "machine",
                name: machine.name,
                tab: "overview",
              })}
              {...own}
            >
              <Clipped className={`max-w-40 ${SNUG_NAME} ${NARROW_NAME}`}>
                {machine.name}
              </Clipped>
            </PageLink>
            <span className="contents @max-[24rem]:hidden">
              {machine.here ? <Badge>this machine</Badge> : null}
              {isTailscaleOnly(machine) ? <Badge>Tailscale only</Badge> : null}
            </span>
            {hasT3os(machine) ? (
              <span className={`${PLATFORM_BADGE} @max-[40rem]:hidden`}>
                <Badge>t3os</Badge>
              </span>
            ) : null}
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

const narrowOf = (key: ColumnKey, fact: ColumnKey) => {
  if (key === "state") {
    return "state";
  }

  return key === fact ? "fact" : undefined;
};

interface MachineRowProps extends Omit<NameCellProps, "machine"> {
  age: string | null;
  phoneFact: ColumnKey;
  cloudflare: Reach["cloudflare"];
  latest: Reach["latest"];
  row: Row;
}

const MachineRowView = ({
  age,
  cloudflare,
  latest,
  phoneFact,
  row,
  ...name
}: MachineRowProps) => {
  const { machine } = row;
  const controls = useMachineControls(machine, latest, cloudflare);
  const { state } = controls.action;

  const answers =
    (state?.phase === "done" || state?.phase === "sending") &&
    controls.actions.includes(state.action);

  return (
    <>
      <tr
        className="group hover:bg-fg/6 scroll-mt-16 transition-[background-color] duration-(--speed-quick) @max-[40rem]:relative"
        id={anchorOf(machine.name)}
      >
        {COLUMNS.map(({ key }) =>
          key === "name" ? (
            <NameCell key={key} machine={machine} {...name} />
          ) : (
            <td
              className={`tabular-nums ${COLUMN_HIDES[key]} ${key === phoneFact ? "@max-[40rem]:block" : ""}`}
              data-narrow={narrowOf(key, phoneFact)}
              key={key}
            >
              {CELLS[key]({ age, row })}
            </td>
          )
        )}
        <MenuCell>
          <MachineRowMenu
            controls={controls}
            machine={machine}
            tabIndex={name.tabIndex}
          />
        </MenuCell>
      </tr>
      {answers ? (
        <AnswerRow columns={COLUMNS.length + 1}>
          <MachineRowNotice controls={controls} />
        </AnswerRow>
      ) : null}
    </>
  );
};

const MachineRow = memo(MachineRowView);

const factOf = ({ key }: Sort) => {
  if (key === "uptime") {
    return "days";
  }

  return key === "name" || key === "state" ? "system" : key;
};

const PEEK_READINGS = [
  ["cpu", "CPU"],
  ["memory", "Memory"],
  ["disk", "Disk"],
] as const;

const widthWords = ({ held, machine }: Row, now: number) => [
  [
    machine.name,
    ...(machine.here ? ["this machine"] : []),
    ...(isTailscaleOnly(machine) ? ["Tailscale only"] : []),
    ...(hasT3os(machine) ? ["t3os"] : []),
  ].join(" "),
  tailnetName(machine) ?? "",
  `${STATE_LABEL[machine.state]} ${held ?? lastSeen(machine, now)}`,
  systemBrand(machine)?.name ?? "",
  "•".repeat(appsWithT3Of(machine).length),
];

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
          const percent = usageOf(machine, key)?.meter.percent;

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
  reach: Reach;
  rows: readonly Row[];
  sort: Sort;
}

/**
 * The machines as ServerOS lists them, flush to the page: the name over where it answers on the
 * tailnet, its state, platform, last 30 days, CPU, memory and disk as a bar and what is used of
 * what there is, and its apps as overlapping round marks. A row is one link to the machine, which
 * arrow keys move between, and the name stays pinned as a narrow window scrolls the rest sideways.
 * Each column's head sorts by it. On a phone, a row has its platform under its state, or what the
 * list is sorted by.
 */
export const MachineTable = ({
  marks,
  now,
  onSort,
  reach,
  rows,
  sort,
}: MachineTableProps) => {
  const sorted = sortRows(rows, sort);

  const fill = useFilled(sorted, {
    reach: sorted.findIndex(({ machine }) => machine.name === leftMachine()),
    words: (row) => widthWords(row, now),
  });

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

  const leave = useCallback(({ relatedTarget }: FocusEvent<HTMLElement>) => {
    if (body.current?.contains(relatedTarget) !== true) {
      setPeeking(false);
    }
  }, []);

  const { show } = fill;
  const last = useRef({ peeking, sorted });

  useLayoutEffect(() => {
    last.current = { peeking, sorted };
  }, [peeking, sorted]);

  const moveFrom = useCallback(
    (event: KeyboardEvent<HTMLAnchorElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }

      if (event.key === " ") {
        event.preventDefault();
        setPeeking((was) => !was);

        return;
      }

      if (event.key === "Escape" && last.current.peeking) {
        event.preventDefault();
        setPeeking(false);

        return;
      }

      const names = last.current.sorted.map(({ machine }) => machine.name);
      const row = event.currentTarget.closest("tr");

      const next = rowAfter(
        event.key,
        names.findIndex((name) => anchorOf(name) === row?.id),
        names.length
      );

      if (next === null) {
        return;
      }

      event.preventDefault();

      const link = () =>
        body.current?.querySelector<HTMLElement>(
          `#${CSS.escape(anchorOf(names[next] ?? ""))} a[data-row]`
        );

      const drawn = link();

      if (drawn) {
        drawn.focus();

        return;
      }

      flushSync(() => {
        show(next, next + 1);
      });
      link()?.focus();
    },
    [show]
  );

  const draw = (row: Row) => {
    const { machine } = row;

    const mark = marks.get(machine.name) ?? null;

    return (
      <MachineRow
        age={row.held ?? lastSeen(machine, now)}
        cloudflare={reach.cloudflare}
        phoneFact={factOf(sort)}
        key={machine.name}
        label={machineLabel(machine, mark)}
        latest={reach.latest}
        marked={marked}
        onBlur={leave}
        onFocusOf={setCurrent}
        onKeyDown={moveFrom}
        row={row}
        severity={mark?.severity ?? null}
        tabIndex={machine.name === stop ? 0 : -1}
      />
    );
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
          {`Sorted by ${sortLabel(sort.key)}, ${sort.direction}. Choose a name to see that machine. Arrow keys, J and K move between machines, and Space peeks at one.`}
        </caption>
        <thead>
          <tr>
            {COLUMNS.map(({ first, key }) => {
              const active = key === sort.key;

              return (
                <th
                  aria-sort={active ? sort.direction : undefined}
                  className={key === "name" ? PINNED : COLUMN_HIDES[key]}
                  key={key}
                  scope="col"
                >
                  <button
                    className="group hover:text-fg relative inline-flex cursor-pointer items-center gap-2 transition-[color] duration-(--speed-quick) after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3"
                    onClick={() => {
                      onSort(key);
                    }}
                    type="button"
                  >
                    {COLUMN_HEAD[key]}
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
            <MenuHead />
          </tr>
        </thead>
        <ListRows data-rests fill={fill} ref={body}>
          {draw}
        </ListRows>
        <WidestRows of={fill.widest}>{draw}</WidestRows>
      </FlushTable>
    </>
  );
};
