"use client";

import { memo, useMemo } from "react";

import { ItemAct } from "@/components/attention";
import { Band } from "@/components/band";
import { SystemMark } from "@/components/brand";
import {
  CARD_LINK,
  ROW_GRID,
  SMALL_ACTION,
  StateText,
  WHOLE_LINK,
} from "@/components/frame";
import { LookRow } from "@/components/look";
import {
  MachineRowMenu,
  MachineRowNotice,
  useMachineControls,
} from "@/components/machine-card";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import type { Reach } from "@/lib/actions";
import { hasAct, saidOf, SEVERITY_LABEL, worstFirst } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { linePath } from "@/lib/chart";
import type { Series } from "@/lib/chart";
import { homeBands, homeFigures, homeFleet } from "@/lib/home";
import type { Card, Figure, Last } from "@/lib/home";
import { idOf } from "@/lib/look";
import type { Look } from "@/lib/look";
import { ago, isTailscaleOnly, lastSeen, LEVEL_WORD } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import { anchorOf } from "@/lib/search";
import { whatItIs } from "@/lib/summary";
import { usageOf } from "@/lib/table";
import type { Row } from "@/lib/table";
import { usagePreference } from "@/lib/view";

const overviewOf = (name: string) =>
  hrefOf({ name, kind: "machine", tab: "overview" });

const READINGS = [
  ["cpu", "CPU"],
  ["memory", "Memory"],
  ["disk", "Disk"],
] as const;

const LEVEL_TEXT = {
  high: "text-destructive",
  ok: "text-fg",
  warning: "text-severity-warning",
} satisfies Record<Level, string>;

const readingsOf = (machine: Machine) =>
  machine.vitals === null || machine.state === "offline"
    ? []
    : READINGS.flatMap(([key, label]) => {
        const meter = usageOf(machine, key)?.meter;

        return meter === undefined ? [] : [{ key, label, meter }];
      });

const SPARK = { height: 10, max: 100, min: 0, width: 32 };

const Spark = ({ values }: { values: Series }) => (
  <svg
    aria-hidden="true"
    className="hidden h-2.5 w-8 shrink-0 overflow-visible @min-[68rem]:block"
    fill="none"
    viewBox={`0 0 ${SPARK.width} ${SPARK.height}`}
  >
    <path
      d={linePath(values, SPARK)}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1"
    />
  </svg>
);

const Readings = ({ day, machine }: Pick<Row, "day" | "machine">) =>
  readingsOf(machine).map(({ key, label, meter }) => {
    const word = LEVEL_WORD[meter.level];

    return (
      <span
        className="inline-flex items-center gap-1 whitespace-nowrap"
        key={key}
      >
        {`${label} `}
        {day === undefined ? null : <Spark values={day[key]} />}
        <span
          className={`min-w-[4ch] text-right tabular-nums ${LEVEL_TEXT[meter.level]}`}
        >
          {meter.percent}
        </span>
        {word === null ? null : <span className="sr-only">{`, ${word}`}</span>}
      </span>
    );
  });

const Sentence = ({ item, leads }: { item: Item; leads: boolean }) => {
  const { action, sentence } = saidOf(item);

  return leads && action.kind === "link" && hasAct(item) ? (
    <PageLink
      className="decoration-line relative z-1 inline-block max-w-full align-top underline-offset-4 hover:underline focus-visible:underline"
      href={action.href}
    >
      {sentence}
    </PageLink>
  ) : (
    sentence
  );
};

const saysHowLong = (item: Item | null) =>
  item?.kind === "offline" && item.for !== null;

interface LastLineProps {
  last: Last;
  now: number;
  underButton: boolean;
}

const LastLine = ({ last, now, underButton }: LastLineProps) => (
  <p className={`text-muted text-xs ${underButton ? "mt-2" : ""}`}>
    {last.said}
    {last.at === null ? null : (
      <>
        {" · "}
        <time className="tabular-nums" dateTime={last.at}>
          {ago(last.at, now)}
        </time>
      </>
    )}
  </p>
);

interface MachineRowProps {
  card: Card;
  now: number;
  reach: Reach;
}

const MachineRowView = ({
  card: { act, item, last, more, row },
  now,
  reach: { cloudflare, latest },
}: MachineRowProps) => {
  const { held, machine } = row;
  const controls = useMachineControls(machine, latest, cloudflare);
  const doing = act ?? item;
  const hasButton = doing !== null && hasAct(doing);

  return (
    <li
      className={`hover:bg-fg/4 relative items-center ${ROW_GRID}`}
      data-rests
      id={anchorOf(machine.name)}
    >
      <div className="flex min-w-0 items-center gap-3 @max-4xl:pr-10">
        <SystemMark className="size-5 shrink-0" machine={machine} />
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-sm leading-5.25">
            <PageLink
              className={`block ${WHOLE_LINK}`}
              href={overviewOf(machine.name)}
            >
              <Clipped>{machine.name}</Clipped>
            </PageLink>
          </h3>
          <p className="text-muted text-xs leading-normal wrap-anywhere">
            {whatItIs(machine, { provider: false })}
          </p>
        </div>
      </div>
      {item === null && last === null ? null : (
        <div className="flex min-w-0 gap-2 wrap-anywhere">
          {item === null ? null : <SeverityMark severity={item.severity} />}
          <div className="min-w-0">
            {item === null ? null : (
              <p>
                <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
                <Sentence item={item} leads={act !== null} />
                {more === 0 ? null : (
                  <span className="text-muted text-xs">{` and ${more} more`}</span>
                )}
              </p>
            )}
            {act === null ? null : (
              <p className="text-muted text-xs">{saidOf(act).sentence}</p>
            )}
            {doing === null ? null : (
              <ItemAct
                cells={{
                  act: "relative z-1 mt-2 flex empty:hidden",
                  button: SMALL_ACTION,
                  note: "relative z-1 empty:hidden [&>*]:mt-2",
                }}
                item={doing}
                machine={machine}
                now={now}
              />
            )}
            {last === null ? null : (
              <LastLine last={last} now={now} underButton={hasButton} />
            )}
          </div>
        </div>
      )}
      <div className="text-muted flex flex-wrap items-center gap-x-4 gap-y-1 text-xs @4xl:col-start-3 @4xl:justify-end">
        <Readings day={row.day} machine={machine} />
        <span className="flex shrink-0 items-center gap-2 tabular-nums">
          <StateText
            held={held}
            machine={machine}
            now={now}
            timed={!saysHowLong(item)}
          />
        </span>
      </div>
      <span className="relative z-1 flex @max-4xl:absolute @max-4xl:top-3 @max-4xl:right-3 @4xl:col-start-4">
        <MachineRowMenu
          controls={controls}
          machine={machine}
          shown={
            doing !== null && saidOf(doing).action.kind === "update"
              ? "update"
              : null
          }
        />
      </span>
      <div className="relative z-1 col-span-full empty:hidden">
        <MachineRowNotice controls={controls} />
      </div>
    </li>
  );
};

const MachineRow = memo(
  MachineRowView,
  saysTheSame(({ card: { last, row }, now }) => [
    lastSeen(row.machine, now),
    last?.at === undefined || last.at === null ? null : ago(last.at, now),
  ])
);

const LEVEL_FILL = {
  high: "bg-destructive",
  ok: "bg-muted",
  warning: "bg-severity-warning",
} satisfies Record<Level, string>;

const FigureCard = ({
  figure: { fill, label, level, note, reading, to, unit, value },
}: {
  figure: Figure;
}) => {
  const word = LEVEL_WORD[level];

  return (
    <li className={`${CARD_LINK} flex flex-col p-4`}>
      <PageLink
        className={`text-muted text-xs ${WHOLE_LINK}`}
        href={hrefOf(to)}
        onClick={() => {
          if (reading !== undefined) {
            usagePreference.choose(reading);
          }
        }}
      >
        {label}
      </PageLink>
      <p className="truncate max-[22rem]:-mr-3">
        <span
          className={`font-heading text-lg tabular-nums ${LEVEL_TEXT[level]}`}
        >
          {value}
        </span>
        <span className="text-muted text-xs">{` ${unit}`}</span>
        {word === null ? null : <span className="sr-only">{`, ${word}`}</span>}
      </p>
      <span
        aria-hidden="true"
        className={`my-2 h-1 overflow-hidden rounded-full ${fill === null ? "" : "bg-line"}`}
      >
        {fill === null ? null : (
          <span
            className={`block h-full rounded-full ${LEVEL_FILL[level]}`}
            style={{ width: `${fill}%` }}
          />
        )}
      </span>
      <p className="text-muted text-xs">
        <Clipped under="li">{note}</Clipped>
      </p>
    </li>
  );
};

const Figures = memo(({ rows }: Pick<FleetProps, "rows">) => (
  <ul
    aria-label="The fleet"
    className="grid grid-cols-2 gap-2 @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none"
  >
    {homeFigures(rows.map(({ machine }) => machine)).map((figure) => (
      <FigureCard figure={figure} key={figure.label} />
    ))}
  </ul>
));

Figures.displayName = "Figures";

interface FleetProps {
  items: readonly Item[];
  looks: readonly Look[];
  now: number;
  reach: Reach;
  rows: readonly Row[];
}

const Reporting = ({ items, looks, now, reach, rows }: FleetProps) => {
  const others = looks.filter(({ kind }) => kind !== "machine");
  const fleet = useMemo(() => homeFleet(rows, items), [items, rows]);
  const bands = homeBands(fleet, others.length > 0);

  return (
    <div className="@container flex flex-col gap-6">
      <Figures rows={rows} />
      {bands.map(({ cards, key, title }) => {
        const machines = cards.map((card) => ({
          row: (
            <MachineRow
              card={card}
              key={card.row.machine.name}
              now={now}
              reach={reach}
            />
          ),
          severity: card.item?.severity ?? "info",
        }));

        if (key !== "look") {
          return (
            <Band
              key={key}
              rows={machines.map(({ row }) => row)}
              title={title}
            />
          );
        }

        const held = worstFirst([
          ...others.map((look) => ({
            row: (
              <LookRow key={idOf(look)} look={look} now={now} reach={reach} />
            ),
            severity: look.severity,
          })),
          ...machines,
        ]);

        return (
          <Band
            all={looks.length}
            key={key}
            rows={held.map(({ row }) => row)}
            title={title}
          />
        );
      })}
    </div>
  );
};

/** Keep peers discovered on the network out of Home's health counts. */
export const Fleet = ({ items, looks, now, reach, rows }: FleetProps) => {
  const { peers = [], reporting = [] } = useMemo(
    () =>
      Object.groupBy(rows, ({ machine }) =>
        isTailscaleOnly(machine) ? "peers" : "reporting"
      ),
    [rows]
  );

  return (
    <>
      {reporting.length === 0 ? null : (
        <Reporting
          items={items}
          looks={looks}
          now={now}
          reach={reach}
          rows={reporting}
        />
      )}
      {peers.length === 0 ? null : (
        <details
          className="border-line border-t pt-3 text-sm"
          open={reporting.length === 0}
        >
          <summary className="text-muted hover:text-fg cursor-pointer py-2 pointer-coarse:py-3">
            Tailscale only
            <span className="ml-2 text-xs tabular-nums">{peers.length}</span>
          </summary>
          <ul className="divide-line divide-y">
            {peers.map(({ held, machine }) => (
              <li key={machine.name}>
                <PageLink
                  className="hover:bg-fg/4 rounded-chip flex items-center gap-3 px-2 py-3"
                  href={overviewOf(machine.name)}
                >
                  <SystemMark machine={machine} />
                  <Clipped>{machine.name}</Clipped>
                  <span className="text-muted ml-auto flex shrink-0 items-center gap-2">
                    <StateText held={held} machine={machine} now={now} />
                  </span>
                </PageLink>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
};
