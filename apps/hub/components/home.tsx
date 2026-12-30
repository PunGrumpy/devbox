"use client";

import { memo, useId, useMemo } from "react";

import { SystemMark } from "@/components/brand";
import {
  ACTION,
  CARD,
  CARD_LINK,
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
import { useRowKeys } from "@/components/row-keys";
import { ShowAll, useFirstRows } from "@/components/show-all";
import type { Reach } from "@/lib/actions";
import { saidOf, SEVERITY_LABEL, worstFirst } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { homeFigures, homeFleet } from "@/lib/home";
import type { Card, Figure, Last } from "@/lib/home";
import { idOf } from "@/lib/look";
import type { Look } from "@/lib/look";
import { ago, isTailscaleOnly, lastSeen, LEVEL_WORD } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import { anchorOf } from "@/lib/search";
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

const ROWS = "*:border-line *:border-t";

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

const Readings = ({ machine }: Pick<Row, "machine">) =>
  readingsOf(machine).map(({ key, label, meter }) => {
    const word = LEVEL_WORD[meter.level];

    return (
      <span
        className="inline-flex items-center gap-1 whitespace-nowrap"
        key={key}
      >
        {`${label} `}
        <span
          className={`min-w-[4ch] text-right tabular-nums ${LEVEL_TEXT[meter.level]}`}
        >
          {meter.percent}
        </span>
        {word === null ? null : <span className="sr-only">{`, ${word}`}</span>}
      </span>
    );
  });

const Trouble = ({ item }: { item: Item }) => {
  const { action, sentence } = saidOf(item);

  return action.kind === "link" ? (
    <PageLink
      className="decoration-line relative z-1 block min-w-0 underline-offset-4 hover:underline focus-visible:underline"
      href={action.href}
    >
      <Clipped>{sentence}</Clipped>
    </PageLink>
  ) : (
    <Clipped>{sentence}</Clipped>
  );
};

const LastSaid = ({ last, now }: { last: Last | null; now: number }) => (
  <p className="text-muted flex min-w-0">
    <Clipped>
      {last === null ? "Nothing needs a look." : last.said}
      {last === null || last.at === null ? null : (
        <>
          {" · "}
          <time className="tabular-nums" dateTime={last.at}>
            {ago(last.at, now)}
          </time>
        </>
      )}
    </Clipped>
  </p>
);

const saysHowLong = (item: Item | null) =>
  item?.kind === "offline" && item.for !== null;

interface MachineCardProps {
  card: Card;
  now: number;
  reach: Reach;
}

const MachineCardView = ({
  card: { item, last, more, row },
  now,
  reach: { cloudflare, latest },
}: MachineCardProps) => {
  const { held, machine } = row;
  const controls = useMachineControls(machine, latest, cloudflare);

  return (
    <li
      className={`${CARD_LINK} flex min-h-28 flex-col gap-1 p-4 text-sm`}
      data-line={machine.name}
      id={anchorOf(machine.name)}
    >
      <div className="flex min-h-7 min-w-0 items-center gap-2">
        <SystemMark className="size-5 shrink-0" machine={machine} />
        <h3 className="font-heading min-w-0 flex-1">
          <PageLink
            className={`line-lead block ${WHOLE_LINK}`}
            href={overviewOf(machine.name)}
          >
            <Clipped>{machine.name}</Clipped>
          </PageLink>
        </h3>
        <span className="text-muted flex shrink-0 items-center gap-2 text-xs tabular-nums">
          <StateText
            held={held}
            machine={machine}
            now={now}
            timed={!saysHowLong(item)}
          />
        </span>
        <span className="relative z-1 -mr-1 flex shrink-0 empty:hidden">
          <MachineRowMenu controls={controls} machine={machine} shown={null} />
        </span>
      </div>
      {item === null ? (
        <LastSaid last={last} now={now} />
      ) : (
        <div className="flex min-w-0 items-center gap-2 [&_.no-mark]:hidden">
          <SeverityMark severity={item.severity} />
          <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
          <Trouble item={item} />
          {more === 0 ? null : (
            <span className="text-muted shrink-0 text-xs">{`and ${more} more`}</span>
          )}
        </div>
      )}
      <div className="text-muted mt-auto flex flex-wrap gap-x-4 gap-y-1 text-xs empty:hidden">
        <Readings machine={machine} />
      </div>
      <div className="relative z-1 empty:hidden">
        <MachineRowNotice controls={controls} />
      </div>
    </li>
  );
};

const MachineCard = memo(
  MachineCardView,
  saysTheSame(({ card: { last, row }, now }) => [
    lastSeen(row.machine, now),
    last?.at === undefined || last.at === null ? null : ago(last.at, now),
  ])
);

const HEAD = "flex h-11 items-center gap-2 px-4 text-sm";

const FigureRow = ({
  figure: { label, level, note, reading, to, unit, value },
}: {
  figure: Figure;
}) => {
  const word = LEVEL_WORD[level];

  return (
    <li className="hover:bg-fg/4 relative flex min-h-10 items-center gap-2 px-4 text-sm pointer-coarse:min-h-11">
      <PageLink
        className={`shrink-0 ${WHOLE_LINK}`}
        href={hrefOf(to)}
        onClick={() => {
          if (reading !== undefined) {
            usagePreference.choose(reading);
          }
        }}
      >
        {label}
      </PageLink>
      <span className="text-muted flex min-w-0 flex-1 text-xs">
        <Clipped under="li">{note}</Clipped>
      </span>
      <p className="shrink-0 tabular-nums">
        <span className={LEVEL_TEXT[level]}>{value}</span>
        <span className="text-muted text-xs">{` ${unit}`}</span>
        {word === null ? null : <span className="sr-only">{`, ${word}`}</span>}
      </p>
    </li>
  );
};

const Figures = memo(({ rows }: Pick<FleetProps, "rows">) => {
  const heading = useId();

  return (
    <section aria-labelledby={heading} className={CARD}>
      <h2 className={`${HEAD} font-heading`} id={heading}>
        The fleet
      </h2>
      <ul className={ROWS}>
        {homeFigures(rows.map(({ machine }) => machine)).map((figure) => (
          <FigureRow figure={figure} key={figure.label} />
        ))}
      </ul>
    </section>
  );
});

Figures.displayName = "Figures";

interface FleetProps {
  items: readonly Item[];
  looks: readonly Look[];
  now: number;
  reach: Reach;
  rows: readonly Row[];
}

const LOOKS = 6;

const Looks = ({
  looks,
  now,
  reach,
}: Pick<FleetProps, "looks" | "now" | "reach">) => {
  const heading = useId();

  return (
    <section aria-labelledby={heading} className={CARD}>
      <div className={HEAD}>
        <h2 className="flex min-w-0 gap-2" id={heading}>
          <span className="font-heading">Needs a look</span>
          <span className="text-muted tabular-nums">{looks.length}</span>
        </h2>
        {looks.length <= LOOKS ? null : (
          <PageLink
            className="text-muted hover:text-fg relative ml-auto text-xs pointer-coarse:after:absolute pointer-coarse:after:-inset-4"
            href={hrefOf({ kind: "look" })}
          >
            See all
          </PageLink>
        )}
      </div>
      {looks.length === 0 ? (
        <p className="border-line text-muted border-t px-4 py-3 text-sm">
          Nothing needs a look.
        </p>
      ) : (
        <ul className={ROWS}>
          {worstFirst(looks)
            .slice(0, LOOKS)
            .map((look) => (
              <LookRow key={idOf(look)} look={look} now={now} reach={reach} />
            ))}
        </ul>
      )}
    </section>
  );
};

const CARDS = 12;

const Machines = ({
  items,
  now,
  reach,
  rows,
}: Pick<FleetProps, "items" | "now" | "reach" | "rows">) => {
  const heading = useId();
  const list = useId();
  const cards = useMemo(() => homeFleet(rows, items), [items, rows]);
  const { shown, toggle } = useFirstRows(cards, { few: CARDS });

  return (
    <section
      aria-labelledby={heading}
      className="@container flex min-w-0 flex-col gap-3"
    >
      <h2 className="sr-only" id={heading}>
        Machines
      </h2>
      <ul
        className="grid grid-cols-[minmax(0,1fr)] gap-3 @xl:grid-cols-2 @5xl:grid-cols-3"
        id={list}
      >
        {shown.map((card) => (
          <MachineCard
            card={card}
            key={card.row.machine.name}
            now={now}
            reach={reach}
          />
        ))}
      </ul>
      <ShowAll className={`${ACTION} self-start`} list={list} toggle={toggle} />
    </section>
  );
};

const Reporting = ({ items, looks, now, reach, rows }: FleetProps) => (
  <div className="@container" ref={useRowKeys()}>
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 @2xl:grid-cols-[21rem_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <Looks looks={looks} now={now} reach={reach} />
        <Figures rows={rows} />
      </div>
      <Machines items={items} now={now} reach={reach} rows={rows} />
    </div>
  </div>
);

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
