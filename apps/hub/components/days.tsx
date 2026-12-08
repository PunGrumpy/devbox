import { Panel, Unknown } from "@/components/frame";
import { ChartPeek } from "@/components/popover";
import { DayStrip } from "@/components/strip";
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

/**
 * A machine's last 30 days across its page, the share of them it was up at the right of the head.
 * The bars stand as tall as the Storage bar.
 */
export const DaysPanel = ({
  month,
  name,
}: {
  month: Uptime | null;
  name: string;
}) => (
  <Panel
    aside={
      <span className="text-ink ml-auto tabular-nums">
        <Percent month={month} />
        {month?.percent === null || month?.percent === undefined ? null : " up"}
      </span>
    }
    title="Last 30 days"
  >
    {month === null ? (
      <p className="text-nav py-1.5">
        <Unknown />
      </p>
    ) : (
      <DaysPeek
        className="mt-1"
        height="h-6"
        label={`State of ${name} over the last 30 days`}
        month={month}
      />
    )}
  </Panel>
);
