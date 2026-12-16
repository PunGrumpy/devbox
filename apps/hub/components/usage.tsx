"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { UsageChart } from "@/components/chart";
import { Choice, Panel } from "@/components/frame";
import { ChartNote } from "@/components/pages";
import { NO_HISTORY, usageText } from "@/lib/machines";
import type { VitalKey } from "@/lib/machines";
import { MONTH_POLL_MS, requestMonth } from "@/lib/month";
import type { MonthAnswer } from "@/lib/month";
import { clockTime, dayTime, usageMark } from "@/lib/readout";
import { markSignedOut } from "@/lib/store";
import { LONG_SPANS, noUsageIn, SPANS, spanUsage, USAGES } from "@/lib/usage";
import type { LongSpan, MachineUsage, SpanKey } from "@/lib/usage";
import { spanPreference, usagePreference } from "@/lib/view";

/** What the Usage chart says while the hub has not answered with its month. */
export const MONTH_ASKED = "Asking the hub for its month of usage.";

/** What the Usage chart says when the hub did not answer with its month. */
export const MONTH_FAILED = "The hub did not answer with its month of usage.";

const DAY_WORDS = "24 hours";

const FILLS_NARROW_FRAME =
  "@max-lg:[&>*]:flex-auto @max-lg:[&>*]:justify-center @max-lg:[&>*]:px-1";

interface StatProps {
  label: string;
  reading: VitalKey;
  value: number;
}

const Stat = ({ label, reading, value }: StatProps) => (
  <span>
    <span className="text-muted">{label}</span>{" "}
    <span className="text-ink">{usageText(reading, value)}</span>
  </span>
);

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

const shownOf = (
  { month, name, now, usage }: Omit<UsageViewProps, "sampled" | "span">,
  long: LongSpan | null
) => {
  if (long === null) {
    return usage;
  }

  return month.kind === "read" ? spanUsage(month.month, name, long, now) : null;
};

const noteOf = (
  month: MonthAnswer,
  shown: MachineUsage | null,
  sampled: boolean,
  words: string
) => {
  if (shown === null) {
    return month.kind === "failed" ? MONTH_FAILED : MONTH_ASKED;
  }

  return sampled ? noUsageIn(words) : NO_HISTORY;
};

interface UsageViewProps {
  /** What the page has of the hub's month, which a span longer than the day draws from. */
  month: MonthAnswer;
  name: string;
  now: number;
  /** Whether the hub has samples of the machine at all, so there is a span to choose. */
  sampled: boolean;
  span: SpanKey;
  usage: MachineUsage;
}

/**
 * The Usage panel as it stands for the span chosen: the day from the snapshot, a week or a month
 * from the hub's hours, or a note while the hub has not answered with them.
 */
export const UsageView = (props: UsageViewProps) => {
  const { month, name, sampled, span } = props;

  const key = useSyncExternalStore(
    usagePreference.subscribe,
    usagePreference.get,
    usagePreference.getServer
  );

  const long = span === "day" ? null : span;
  const words = long === null ? DAY_WORDS : LONG_SPANS[long].words;
  const shown = shownOf(props, long);
  const label = USAGES.find((each) => each.key === key)?.label ?? key;

  const reported =
    shown !== null && USAGES.some((each) => shown[each.key].summary !== null);

  const summary = shown?.[key].summary ?? null;

  return (
    <Panel
      icon="chart"
      meta={
        summary === null ? null : (
          <span className="ml-auto flex gap-3 tabular-nums">
            <Stat label="avg" reading={key} value={summary.average} />
            <Stat label="peak" reading={key} value={summary.peak} />
          </span>
        )
      }
      title="Usage"
      tools={
        sampled ? (
          <>
            {reported ? (
              <Choice
                className={FILLS_NARROW_FRAME}
                label="Reading"
                onChoose={(chosen) => {
                  usagePreference.choose(chosen);
                }}
                options={USAGES}
                value={key}
              />
            ) : null}
            <Choice
              className={FILLS_NARROW_FRAME}
              label="Span"
              onChoose={(chosen) => {
                spanPreference.choose(chosen);
              }}
              options={SPANS}
              value={span}
            />
          </>
        ) : undefined
      }
    >
      {shown === null || summary === null ? (
        <ChartNote>{noteOf(month, shown, sampled, words)}</ChartNote>
      ) : (
        <UsageChart
          buckets={shown[key].buckets.map(
            (bucket) =>
              bucket && {
                average: bucket.average / summary.per,
                peak: bucket.peak / summary.per,
              }
          )}
          label={`${label} on ${name} over the last ${words}`}
          level={summary.level}
          mark={(hovered) =>
            usageMark(
              key,
              summary,
              shown[key].buckets,
              hovered,
              long === null ? clockTime : dayTime
            )
          }
          max={summary.max}
          peak={summary.peakBucket}
          readouts={shown[key].readouts}
          times={long === null ? undefined : LONG_SPANS[long].times}
        />
      )}
    </Panel>
  );
};

interface UsagePanelProps {
  name: string;
  now: number;
  /** Whether the hub has samples of the machine at all. */
  sampled: boolean;
  usage: MachineUsage;
}

/**
 * A machine's load, CPU, memory, disk or network over the last day, week or month, whichever the
 * person chose, with the span's mean and peak beside its title. This browser remembers both
 * choices. The page asks the hub for the month only while a longer span shows.
 */
export const UsagePanel = ({ name, now, sampled, usage }: UsagePanelProps) => {
  const span = useSyncExternalStore(
    spanPreference.subscribe,
    spanPreference.get,
    spanPreference.getServer
  );

  const month = useMonth(span !== "day");

  return (
    <UsageView
      month={month}
      name={name}
      now={now}
      sampled={sampled}
      span={span}
      usage={usage}
    />
  );
};
