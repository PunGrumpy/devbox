"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { IconTile, SystemMark } from "@/components/brand";
import { ACTION, Choice, StateText } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { agentsAtWork, HOME_SHOWS, homeFleet, homeSentence } from "@/lib/home";
import type { Card, HomeShow } from "@/lib/home";
import { isTailscaleOnly, LEVEL_WORD } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { whatItIs } from "@/lib/summary";
import { usageOf } from "@/lib/table";
import type { Row } from "@/lib/table";

const CARDS = 12;

const overviewOf = (name: string) =>
  hrefOf({ name, kind: "machine", tab: "overview" });

const WHOLE_LINK =
  "outline-none after:absolute after:inset-0 after:rounded-panel focus-visible:after:outline-2 focus-visible:after:outline-(--focus)";

const READINGS = [
  ["cpu", "CPU"],
  ["memory", "Memory"],
  ["disk", "Disk"],
] as const;

const LEVEL_TEXT = {
  high: "text-destructive",
  ok: "text-ink",
  warning: "text-severity-warning",
} satisfies Record<Level, string>;

const readingsOf = ({ state, vitals }: Machine) =>
  vitals === null || state === "offline"
    ? []
    : READINGS.flatMap(([key, label]) => {
        const meter = usageOf(vitals, key)?.meter;

        return meter === undefined ? [] : [{ key, label, meter }];
      });

const Readings = ({ machine }: { machine: Machine }) => (
  <p className="min-w-0 truncate">
    {readingsOf(machine).map(({ key, label, meter }, at) => {
      const word = LEVEL_WORD[meter.level];

      return (
        <span key={key}>
          {at === 0 ? null : <span aria-hidden="true">{" · "}</span>}
          {`${label} `}
          <span className={`tabular-nums ${LEVEL_TEXT[meter.level]}`}>
            {meter.percent}
          </span>
          {word === null ? null : (
            <span className="sr-only">{`, ${word}`}</span>
          )}
        </span>
      );
    })}
  </p>
);

const Sentence = ({ item }: { item: Item }) => {
  const { action, sentence } = saidOf(item);

  const said = (
    <Clipped
      className="@max-xl:wrap-anywhere @max-xl:whitespace-normal"
      under="li"
    >
      {sentence}
    </Clipped>
  );

  return action.kind === "link" && action.href !== overviewOf(item.machine) ? (
    <PageLink
      className="decoration-rule relative z-1 inline-block max-w-full align-top underline-offset-4 hover:underline focus-visible:underline"
      href={action.href}
    >
      {said}
    </PageLink>
  ) : (
    said
  );
};

const Look = ({ item, more }: Pick<Card, "item" | "more">) =>
  item === null ? (
    <p className="text-soft">Nothing needs a look.</p>
  ) : (
    <div className="flex gap-2">
      <span className="flex h-5.25 shrink-0 items-center">
        <SeverityMark severity={item.severity} />
        <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
      </span>
      <div className="min-w-0">
        <p>
          <Sentence item={item} />
        </p>
        {more === 0 ? null : <p className="text-soft">{`and ${more} more`}</p>}
      </div>
    </div>
  );

const saysHowLong = (item: Item | null) =>
  item?.kind === "offline" && item.for !== null;

const MachineCard = ({
  card: { item, more, row },
  now,
}: {
  card: Card;
  now: number;
}) => {
  const { held, machine } = row;
  const agents = agentsAtWork(machine);

  return (
    <li className="edge rounded-panel text-nav relative flex min-w-0 flex-col gap-4 p-5 leading-normal hover:[--fill:var(--hover)]">
      <div className="flex items-center gap-3">
        <IconTile>
          <SystemMark className="size-5" machine={machine} />
        </IconTile>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <h3 className="text-body min-w-0 leading-5.25 font-medium">
              <PageLink
                className={`block ${WHOLE_LINK}`}
                href={overviewOf(machine.name)}
              >
                <Clipped>{machine.name}</Clipped>
              </PageLink>
            </h3>
            <span className="text-soft ml-auto flex shrink-0 items-center gap-1.5">
              <StateText
                held={held}
                machine={machine}
                now={now}
                timed={!saysHowLong(item)}
              />
            </span>
          </div>
          <p className="text-soft truncate">
            {whatItIs(machine, { provider: false })}
          </p>
        </div>
      </div>
      <div className="min-h-10.5">
        <Look item={item} more={more} />
      </div>
      <div className="text-soft flex min-h-5.25 flex-wrap items-center justify-between gap-x-3">
        <Readings machine={machine} />
        {agents === null ? null : <p className="shrink-0">{agents}</p>}
      </div>
    </li>
  );
};

const NONE = {
  all: "No machines yet.",
  look: "No machine needs a look.",
  offline: "No machine is offline.",
} as const satisfies Record<HomeShow, string>;

interface CardsProps {
  cards: readonly Card[];
  now: number;
}

const Cards = ({ cards, now }: CardsProps) => {
  const [open, setOpen] = useState(false);
  const list = useId();
  const grid = useRef<HTMLUListElement>(null);
  const shown = open ? cards : cards.slice(0, CARDS);

  const showAll = () => {
    flushSync(() => {
      setOpen(true);
    });
    grid.current?.children[CARDS]?.querySelector("a")?.focus();
  };

  return (
    <>
      <ul
        className="grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3"
        id={list}
        ref={grid}
      >
        {shown.map((card) => (
          <MachineCard card={card} key={card.row.machine.name} now={now} />
        ))}
      </ul>
      {cards.length > CARDS ? (
        <button
          aria-controls={list}
          aria-expanded={open}
          className={`${ACTION} self-start`}
          onClick={() => {
            if (open) {
              setOpen(false);
            } else {
              showAll();
            }
          }}
          type="button"
        >
          {open ? "Show fewer" : `Show all ${cards.length}`}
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

const Reporting = ({ items, now, rows }: FleetProps) => {
  const [show, setShow] = useState<HomeShow>("all");
  const cards = homeFleet(rows, items);
  const countOf = (key: HomeShow) => cards.filter(HOME_SHOWS[key]).length;
  const shown = cards.filter(HOME_SHOWS[show]);
  const online = rows.filter(({ machine }) => machine.state === "online");

  return (
    <div className="@container flex flex-col gap-4">
      <header className="mb-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="text-2xl font-medium tracking-[-0.02em] tabular-nums">
            {`${online.length} of ${rows.length} online`}
          </h2>
          <p className="text-nav text-soft mt-1 leading-normal">
            {homeSentence(countOf("look"))}
          </p>
        </div>
        <Choice
          className="text-nav"
          label="Machines to show"
          onChoose={setShow}
          options={[
            { count: rows.length, key: "all", label: "All" },
            { count: countOf("look"), key: "look", label: "Needs a look" },
            { count: countOf("offline"), key: "offline", label: "Offline" },
          ]}
          value={show}
        />
      </header>
      {shown.length === 0 ? (
        <p className="text-nav text-soft">{NONE[show]}</p>
      ) : (
        <Cards cards={shown} key={show} now={now} />
      )}
    </div>
  );
};

/** Keep peers discovered on the network out of Home's health counts. */
export const Fleet = ({ items, now, rows }: FleetProps) => {
  const { peers = [], reporting = [] } = Object.groupBy(rows, ({ machine }) =>
    isTailscaleOnly(machine) ? "peers" : "reporting"
  );

  return (
    <>
      {reporting.length === 0 ? null : (
        <Reporting items={items} now={now} rows={reporting} />
      )}
      {peers.length === 0 ? null : (
        <details
          className="group border-rule-half text-nav border-t pt-3"
          open={reporting.length === 0}
        >
          <summary className="text-soft hover:text-ink flex cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
            <ChevronIcon className="size-3 rotate-90 group-open:rotate-180" />
            Tailscale only
            <span className="text-xs tabular-nums">{peers.length}</span>
          </summary>
          <ul className="divide-rule-half divide-y">
            {peers.map(({ held, machine }) => (
              <li key={machine.name}>
                <PageLink
                  className="hover:bg-wash flex items-center gap-3 rounded-md px-2 py-3"
                  href={overviewOf(machine.name)}
                >
                  <SystemMark machine={machine} />
                  <Clipped>{machine.name}</Clipped>
                  <span className="text-soft ml-auto flex shrink-0 items-center gap-1.5">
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
