"use client";

import { useId, useState } from "react";

import { AppMarks } from "@/components/apps";
import { SystemMark } from "@/components/brand";
import { ACTION, Choice, StateText, Unknown } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { MiniDays } from "@/components/strip";
import { Fill } from "@/components/vitals";
import { saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { agentsAtWork, homeFleet, homeSentence } from "@/lib/home";
import type { Flagged } from "@/lib/home";
import { LEVEL_WORD } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { usageOf } from "@/lib/table";
import type { Row } from "@/lib/table";
import { percentText } from "@/lib/uptime";
import type { Uptime } from "@/lib/uptime";

const TILES = 12;

const COLUMNS = "@xl:grid-cols-2 @4xl:grid-cols-3";

const overviewOf = (name: string) =>
  hrefOf({ name, kind: "machine", tab: "overview" });

const WHOLE_LINK =
  "outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-(--focus)";

const METERS = [
  ["cpu", "CPU"],
  ["memory", "Memory"],
  ["disk", "Disk"],
] as const;

const readingOf = (
  { state, vitals }: Machine,
  key: (typeof METERS)[number][0]
) => (vitals === null || state === "offline" ? null : usageOf(vitals, key));

const Meters = ({ machine }: { machine: Machine }) => (
  <dl className="grid grid-cols-3 gap-x-4">
    {METERS.map(([key, label]) => {
      const meter = readingOf(machine, key)?.meter;
      const word = meter === undefined ? null : LEVEL_WORD[meter.level];

      return (
        <div className="min-w-0" key={key}>
          <dt className="text-soft text-xs">{label}</dt>
          <dd className="text-nav mt-0.5 tabular-nums">
            {meter === undefined ? (
              <Unknown />
            ) : (
              <span
                className={meter.level === "high" ? "text-destructive" : ""}
              >
                {meter.percent}
              </span>
            )}
            {word === null ? null : (
              <span className="sr-only">{`, ${word}`}</span>
            )}
            <span
              aria-hidden="true"
              className="bg-rule-half mt-1.5 block h-1 overflow-hidden rounded-xs"
            >
              {meter === undefined ? null : (
                <Fill
                  className="rounded-xs"
                  fill={meter.fill}
                  level={meter.level}
                />
              )}
            </span>
          </dd>
        </div>
      );
    })}
  </dl>
);

const Days = ({ month }: { month: Uptime | null }) =>
  month === null ? null : (
    <span className="flex min-w-0 justify-end overflow-hidden *:shrink-0">
      <MiniDays days={month.days} />
      {month.percent === null ? null : (
        <span className="sr-only">
          {`Up ${percentText(month.percent)} of the last 30 days`}
        </span>
      )}
    </span>
  );

const Sentence = ({ item }: { item: Item }) => {
  const { action, sentence } = saidOf(item);

  return action.kind === "link" && action.href !== overviewOf(item.machine) ? (
    <PageLink
      className="decoration-rule relative z-1 underline underline-offset-4 hover:decoration-current"
      href={action.href}
    >
      {sentence}
    </PageLink>
  ) : (
    sentence
  );
};

const heldOn = ({ item, row }: Flagged) =>
  item.kind === "offline" ? (item.for ?? row.held) : row.held;

const Tile = ({ flagged, now }: { flagged: Flagged; now: number }) => {
  const {
    item,
    more,
    row: { machine, month },
  } = flagged;

  return (
    <li className="edge rounded-panel relative flex min-w-0 flex-col p-4 hover:[--fill:var(--hover)]">
      <div className="flex items-center gap-2">
        <span className="contents [&>span:empty]:hidden">
          <SystemMark machine={machine} />
        </span>
        <h3 className="min-w-0 truncate font-medium">
          <PageLink
            className={`${WHOLE_LINK} after:rounded-panel`}
            href={overviewOf(machine.name)}
          >
            {machine.name}
          </PageLink>
        </h3>
        <span className="text-soft text-nav ml-auto flex shrink-0 items-center gap-1.5">
          <StateText held={heldOn(flagged)} machine={machine} now={now} />
        </span>
      </div>
      <div className="mt-3 mb-4 flex min-h-10.5 gap-2">
        <span className="flex h-5.25 items-center">
          <SeverityMark severity={item.severity} />
          <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
        </span>
        <div className="min-w-0">
          <p className="text-nav line-clamp-2 leading-normal wrap-anywhere">
            <Sentence item={item} />
          </p>
          {more === 0 ? null : (
            <p className="text-soft text-xs leading-normal">{`and ${more} more`}</p>
          )}
        </div>
      </div>
      <div className="mt-auto">
        <Meters machine={machine} />
        <div className="text-soft mt-4 flex h-5 items-center justify-between gap-3 text-xs">
          <Days month={month} />
          <span className="ml-auto shrink-0">
            {agentsAtWork(machine) ?? <AppMarks machine={machine} />}
          </span>
        </div>
      </div>
    </li>
  );
};

const Line = ({ now, row: { held, machine } }: { now: number; row: Row }) => {
  const cpu = readingOf(machine, "cpu");

  return (
    <li className="border-rule-half hover:bg-hover relative grid h-11 min-w-0 grid-cols-[1rem_minmax(0,1fr)_auto_3rem] items-center gap-x-2.5 border-b">
      <SystemMark machine={machine} />
      <PageLink
        className={`${WHOLE_LINK} text-nav truncate focus-visible:after:-outline-offset-2`}
        href={overviewOf(machine.name)}
      >
        {machine.name}
      </PageLink>
      <span className="text-soft flex items-center gap-1.5 text-xs">
        <StateText held={held} machine={machine} now={now} />
      </span>
      <span className="text-soft text-right text-xs tabular-nums">
        {cpu === null ? null : (
          <>
            <span className="sr-only">CPU </span>
            {cpu.meter.percent}
          </>
        )}
      </span>
    </li>
  );
};

const NONE = {
  all: null,
  look: "No machine needs a look.",
  offline: "No machine is offline.",
} as const;

type Show = keyof typeof NONE;

interface TilesProps {
  machines: readonly Flagged[];
  now: number;
}

const Tiles = ({ machines, now }: TilesProps) => {
  const [open, setOpen] = useState(false);
  const list = useId();
  const shown = open ? machines : machines.slice(0, TILES);

  return (
    <>
      <ul className={`grid gap-3 ${COLUMNS}`} id={list}>
        {shown.map((flagged) => (
          <Tile flagged={flagged} key={flagged.row.machine.name} now={now} />
        ))}
      </ul>
      {machines.length > TILES ? (
        <button
          aria-controls={list}
          aria-expanded={open}
          className={`${ACTION} self-start`}
          onClick={() => {
            setOpen((was) => !was);
          }}
          type="button"
        >
          {open ? "Show fewer" : `Show all ${machines.length}`}
        </button>
      ) : null}
    </>
  );
};

interface FleetProps {
  items: readonly Item[];
  now: number;
  rows: readonly Row[];
}

/**
 * The fleet on Home: how many machines are online, then a tile for each machine that needs a look,
 * most urgent first, then a line for each that is fine. A tile says the one thing that matters most
 * about its machine, how full it is, its last 30 days and what its agents are at. The whole tile
 * opens the machine, and its sentence opens where that one thing can be dealt with.
 */
export const Fleet = ({ items, now, rows }: FleetProps) => {
  const [show, setShow] = useState<Show>("all");
  const fineId = useId();
  const { fine, flagged, offline, online } = homeFleet(rows, items);
  const tiles = show === "offline" ? offline : flagged;

  return (
    <div className="@container flex flex-col gap-4">
      <header className="mb-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="text-2xl font-medium tracking-[-0.02em] tabular-nums">
            {`${online} of ${rows.length} online`}
          </h2>
          <p className="text-nav text-soft mt-1 leading-normal">
            {homeSentence(flagged.length)}
          </p>
        </div>
        <Choice
          className="text-nav"
          label="Machines to show"
          onChoose={setShow}
          options={[
            { count: rows.length, key: "all", label: "All" },
            { count: flagged.length, key: "look", label: "Needs a look" },
            { count: offline.length, key: "offline", label: "Offline" },
          ]}
          value={show}
        />
      </header>
      {tiles.length === 0 && NONE[show] !== null ? (
        <p className="text-nav text-soft">{NONE[show]}</p>
      ) : null}
      {tiles.length === 0 ? null : (
        <Tiles key={show} machines={tiles} now={now} />
      )}
      {show === "all" && fine.length > 0 ? (
        <section aria-labelledby={fineId} className="mt-4 first:mt-0">
          <h3
            className="text-nav border-rule-half flex gap-2 border-b pb-2.5 font-medium"
            id={fineId}
          >
            Fine
            <span className="text-soft font-normal tabular-nums">
              {fine.length}
            </span>
          </h3>
          <ul className={`grid gap-x-8 ${COLUMNS}`}>
            {fine.map((row) => (
              <Line key={row.machine.name} now={now} row={row} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
};
