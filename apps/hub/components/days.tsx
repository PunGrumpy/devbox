import type { PropsWithChildren } from "react";

import { Card, EmptyCard, Frame, Unknown } from "@/components/frame";
import { OutageCard } from "@/components/outages";
import { ChartPeek } from "@/components/popover";
import { DayStrip, TallStrip } from "@/components/strip";
import { NO_HISTORY, sampled } from "@/lib/machines";
import type { BarState, MachineState, Outage } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import { dayReadouts, percentText } from "@/lib/uptime";
import type { Uptime } from "@/lib/uptime";

const Percent = ({ month }: { month: Uptime | null }) =>
  month === null || month.percent === null ? (
    <Unknown />
  ) : (
    percentText(month.percent)
  );

interface DaysPeekProps {
  className?: string;
  focusable?: boolean;
  height: string;
  label: string;
  month: Uptime;
}

const DaysPeek = ({
  className = "",
  focusable = true,
  height,
  label,
  month,
}: DaysPeekProps) => (
  <ChartPeek
    className={`rounded-sm ${className}`}
    focusable={focusable}
    label={label}
    readouts={dayReadouts(month)}
  >
    {(shown) => <DayStrip className={height} days={month.days} shown={shown} />}
  </ChartPeek>
);

/** A machine card's last 30 days, with the share of them it was up at the right. */
export const CardDays = ({
  month,
  name,
}: {
  month: Uptime | null;
  name: string;
}) => (
  <div className="mt-4 flex items-start gap-3">
    {month === null ? (
      <span className="text-muted min-w-0 flex-1 text-xs">Last 30 days</span>
    ) : (
      <DaysPeek
        className="min-w-0 flex-1"
        focusable={false}
        height="h-3"
        label={`State of ${name} over the last 30 days`}
        month={month}
      />
    )}
    <span className="text-nav -mt-0.5 shrink-0 tabular-nums">
      <Percent month={month} />
    </span>
  </div>
);

interface SpanProps extends PropsWithChildren {
  label: string;
  said: string | null;
}

const Span = ({ children, label, said }: SpanProps) => (
  <div>
    <div className="mb-2 flex items-baseline gap-3">
      <h3 className="text-muted text-xs">{label}</h3>
      {said === null ? null : (
        <span className="text-nav ml-auto tabular-nums">{said}</span>
      )}
    </div>
    {children}
  </div>
);

const monthSaid = ({ outages, percent }: Uptime) =>
  [
    ...(percent === null ? [] : [`${percentText(percent)} up`]),
    outages === 0
      ? "no outages"
      : `${outages} ${outages === 1 ? "outage" : "outages"}`,
  ].join(", ");

interface UptimeFrameProps {
  /** What each of the day's bars says, in the order of `bars`. */
  barReadouts: readonly Readout[];
  /** The machine's state over the last 24 hours, half an hour a bar. */
  bars: readonly BarState[];
  /** How long it has been in its state, or null when the hub does not know. */
  held: string | null;
  month: Uptime | null;
  name: string;
  now: number;
  /** What the hub keeps, or undefined from a hub too old to keep any. */
  outages: readonly Outage[] | undefined;
  state: MachineState;
  /** The share of the last 24 hours it was up, or null. */
  uptime: number | null;
}

/**
 * How a machine has stayed up: how long it has been in its state in the head, its last 30 days a
 * bar a day and its last 24 hours a bar each half hour, each with the share it was up, and under
 * them the outages the hub recorded. A span the hub has no record of is left out.
 */
export const UptimeFrame = ({
  barReadouts,
  bars,
  held,
  month,
  name,
  now,
  outages,
  state,
  uptime,
}: UptimeFrameProps) => {
  const day = sampled(bars);

  return (
    <Frame
      icon="clock"
      meta={
        held === null
          ? null
          : `${state === "offline" ? "Offline" : "Online"} for ${held}`
      }
      title="Uptime"
    >
      {month === null && !day ? (
        <EmptyCard>{NO_HISTORY}</EmptyCard>
      ) : (
        <Card className="gap-5">
          {month === null ? null : (
            <Span label="Last 30 days" said={monthSaid(month)}>
              <DaysPeek
                height="h-6"
                label={`State of ${name} over the last 30 days`}
                month={month}
              />
            </Span>
          )}
          {day ? (
            <Span
              label="Last 24 hours"
              said={uptime === null ? null : `${uptime}% up`}
            >
              <ChartPeek
                className="h-6 rounded-sm"
                label={`State of ${name} over the last 24 hours`}
                readouts={barReadouts}
              >
                {(shown) => <TallStrip bars={bars} shown={shown} />}
              </ChartPeek>
              <div
                aria-hidden="true"
                className="text-muted mt-1.5 flex justify-between text-xs"
              >
                <span>24 hours ago</span>
                <span>Now</span>
              </div>
            </Span>
          ) : null}
        </Card>
      )}
      <OutageCard machine={name} now={now} outages={outages} />
    </Frame>
  );
};
