"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { KeyboardEvent } from "react";

import { UsageChart } from "@/components/chart";
import { Choice, QUIET_LINK, Section, Unknown } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Fill } from "@/components/vitals";
import { LEVEL_WORD } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import { MONTH_POLL_MS, requestMonth } from "@/lib/month";
import type { MonthAnswer } from "@/lib/month";
import { behindOf, readingsOf } from "@/lib/readings";
import type { LatencyDay, Reading, ReadingKey } from "@/lib/readings";
import { hrefOf } from "@/lib/route";
import { markSignedOut } from "@/lib/store";
import { storageOf } from "@/lib/summary";
import { SPANS } from "@/lib/usage";
import type { MachineUsage, SpanKey } from "@/lib/usage";
import { spanPreference, usagePreference } from "@/lib/view";

const useMonth = (wanted: boolean) => {
  const [answer, setAnswer] = useState<MonthAnswer>({ kind: "asked" });

  useEffect(() => {
    let live = true;
    let timer: number | undefined;

    const read = async () => {
      const answered = await requestMonth();

      if (!live) {
        return;
      }

      if (answered.kind === "signed-out") {
        markSignedOut();
      } else {
        setAnswer((before) =>
          answered.kind === "failed" && before.kind === "read"
            ? before
            : answered
        );
      }
    };

    if (wanted) {
      void read();
      timer = window.setInterval(() => {
        void read();
      }, MONTH_POLL_MS);
    }

    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [wanted]);

  return answer;
};

const LevelWord = ({ level }: { level: Level }) =>
  LEVEL_WORD[level] === null ? null : (
    <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
  );

type Storage = NonNullable<ReturnType<typeof storageOf>>;

const Disks = ({ storage: { disks, swap } }: { storage: Storage }) => (
  <>
    <h3 className="text-nav font-heading mb-1">Disks</h3>
    <ul>
      {[
        ...disks,
        ...(swap === undefined || swap === null
          ? []
          : [{ meter: swap, mount: "Swap" }]),
      ].map(({ meter, mount }) => (
        <li
          className="text-nav grid min-h-8 grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-x-4 @md:grid-cols-[minmax(0,1fr)_auto_6rem_2.5rem] @3xl:grid-cols-[minmax(0,1fr)_auto_2.5rem]"
          key={mount}
        >
          <Clipped>{mount}</Clipped>
          <span className="text-soft tabular-nums">{meter.value}</span>
          <span
            aria-hidden="true"
            className="bg-rule-half hidden h-1 overflow-hidden rounded-xs @md:block @3xl:hidden"
          >
            <Fill
              className="rounded-xs"
              fill={meter.fill}
              level={meter.level}
            />
          </span>
          <span
            className={`text-right tabular-nums ${meter.level === "high" ? "text-destructive" : ""}`}
          >
            {meter.percent}
            <LevelWord level={meter.level} />
          </span>
        </li>
      ))}
    </ul>
  </>
);

interface BehindProps {
  behind: NonNullable<ReturnType<typeof behindOf>>;
  name: string;
}

const Behind = ({ behind, name }: BehindProps) => (
  <>
    <div className="mb-1 flex items-baseline justify-between gap-3">
      <h3 className="text-nav font-heading">{behind.title}</h3>
      <PageLink
        className={QUIET_LINK}
        href={hrefOf({ name, kind: "machine", tab: behind.tab })}
      >
        {behind.link}
      </PageLink>
    </div>
    <ul>
      {behind.lines.map(({ key, name: what, value }) => (
        <li
          className="text-nav flex min-h-8 items-center justify-between gap-4"
          key={key}
        >
          <Clipped>{what}</Clipped>
          <span className="text-soft shrink-0 tabular-nums">{value}</span>
        </li>
      ))}
    </ul>
  </>
);

const besideOf = (machine: Machine, key: ReadingKey) => {
  if (key === "disk") {
    const storage = storageOf(machine);

    return storage === null ? null : <Disks storage={storage} />;
  }

  const behind = behindOf(machine, key);

  return behind === null ? null : (
    <Behind behind={behind} name={machine.name} />
  );
};

const MOVES = new Map<string, (at: number, count: number) => number>([
  ["ArrowLeft", (at, count) => (at - 1 + count) % count],
  ["ArrowRight", (at, count) => (at + 1) % count],
  ["End", (_, count) => count - 1],
  ["Home", () => 0],
]);

interface ReadingTabsProps {
  current: ReadingKey;
  id: string;
  readings: readonly Reading[];
}

const ReadingTabs = ({ current, id, readings }: ReadingTabsProps) => {
  const tabs = useRef<HTMLDivElement>(null);

  const handleMove = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const at = readings.findIndex(({ key }) => key === current);
    const next = readings[MOVES.get(event.key)?.(at, readings.length) ?? -1];

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    usagePreference.choose(next.key);
    tabs.current
      ?.querySelector<HTMLElement>(`[data-reading="${next.key}"]`)
      ?.focus();
  };

  return (
    <div
      aria-label="Reading"
      className="border-rule-half grid grid-cols-3 border-b @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none"
      ref={tabs}
      role="tablist"
    >
      {readings.map(({ key, label, level, now }) => (
        <button
          aria-controls={`${id}-panel`}
          aria-selected={key === current}
          className="text-soft hover:bg-hover aria-selected:text-ink cursor-pointer rounded-none px-4 py-3 text-left transition-[color,background-color] duration-(--speed-quick) focus-visible:-outline-offset-2 aria-selected:shadow-[inset_0_-2px_0_var(--ink)]"
          data-reading={key}
          id={`${id}-${key}`}
          key={key}
          onClick={() => {
            usagePreference.choose(key);
          }}
          onKeyDown={handleMove}
          role="tab"
          tabIndex={key === current ? 0 : -1}
          type="button"
        >
          <span className="text-nav block">{label}</span>{" "}
          <span
            className={`mt-1 block text-xl leading-tight tracking-[-0.02em] tabular-nums ${level === "high" ? "text-destructive" : "text-ink"}`}
          >
            {now ?? <Unknown />}
            <LevelWord level={level} />
          </span>
        </button>
      ))}
    </div>
  );
};

interface InstrumentProps {
  machine: Machine;
  readings: readonly [Reading, ...Reading[]];
  times: readonly string[];
  words: string;
}

const Instrument = ({ machine, readings, times, words }: InstrumentProps) => {
  const id = useId();

  const chosen = useSyncExternalStore(
    usagePreference.subscribe,
    usagePreference.get,
    usagePreference.getServer
  );

  const reading = readings.find(({ key }) => key === chosen) ?? readings[0];
  const { key, label, note, say, trace } = reading;
  const beside = besideOf(machine, key);

  return (
    <div className="border-rule rounded-panel overflow-hidden border">
      <ReadingTabs current={key} id={id} readings={readings} />
      <div
        aria-labelledby={`${id}-${key}`}
        className={`grid gap-x-8 gap-y-6 p-4 ${beside === null ? "" : "@3xl:grid-cols-[minmax(0,1fr)_17rem]"}`}
        id={`${id}-panel`}
        role="tabpanel"
        tabIndex={0}
      >
        <div className="text-nav text-soft min-h-70 min-w-0">
          {trace === null ? (
            <p className="leading-normal">{note}</p>
          ) : (
            <>
              <p className="mb-4 min-h-5 tabular-nums">{trace.said}</p>
              <UsageChart
                {...trace}
                label={`${label} on ${machine.name} over the last ${words}`}
                say={say}
                times={times}
              />
            </>
          )}
        </div>
        {beside === null ? null : <div className="min-w-0">{beside}</div>}
      </div>
    </div>
  );
};

interface UsageProps {
  latency: LatencyDay;
  machine: Machine;
  now: number;
  /** Whether the hub has samples of the machine at all, so there is a span to choose. */
  sampled: boolean;
  usage: MachineUsage;
}

interface UsageViewProps extends UsageProps {
  /** What the page has of the hub's month, which a span longer than the day draws from. */
  month: MonthAnswer;
  span: SpanKey;
}

/**
 * Usage as it stands for the span chosen: every reading is a tab that says what it is now, and the
 * chosen one fills the one chart, with what is behind it alongside. A reading with nothing to draw
 * over the span says why in the chart's place, and a machine with no readings has one line.
 */
export const UsageView = (props: UsageViewProps) => {
  const { machine, sampled, span } = props;
  const { note, readings, times, words } = readingsOf(props);
  const [first, ...rest] = readings;

  return (
    <Section
      action={
        sampled ? (
          <Choice
            className="text-nav"
            label="Span"
            onChoose={(chosen) => {
              spanPreference.choose(chosen);
            }}
            options={SPANS}
            value={span}
          />
        ) : undefined
      }
      title="Usage"
    >
      {first === undefined ? (
        <p className="text-nav text-soft leading-normal">{note}</p>
      ) : (
        <Instrument
          machine={machine}
          readings={[first, ...rest]}
          times={times}
          words={words}
        />
      )}
    </Section>
  );
};

/**
 * What a machine uses and how fast it answers, now and over the last day, week or month. This
 * browser remembers the reading and the span chosen. The page asks the hub for the month only
 * while a longer span shows. A machine the hub never sampled has no span to choose, so it shows
 * the day whatever the browser remembers.
 */
export const Usage = (props: UsageProps) => {
  const chosen = useSyncExternalStore(
    spanPreference.subscribe,
    spanPreference.get,
    spanPreference.getServer
  );

  const span = props.sampled ? chosen : "day";
  const month = useMonth(span !== "day");

  return <UsageView {...props} month={month} span={span} />;
};
