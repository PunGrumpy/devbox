import { DAYS } from "@/lib/uptime";
import type { DayState, UptimeDay } from "@/lib/uptime";

const ringed = (bar: number, shown: number | null) =>
  bar === shown ? "outline outline-offset-1 outline-ink" : "";

const DAY_IDS = Array.from({ length: DAYS }, (_, day) => `day-${day}`);

const DAY_CLASS = {
  down: "bg-severity-warning",
  none: "shadow-[inset_0_-1px_0_var(--rule)]",
  up: "bg-soft",
} satisfies Record<DayState, string>;

interface DaysProps {
  days: readonly UptimeDay[];
  /** The day a popover reads out, marked with a ring, or null. */
  shown?: number | null;
}

/** The last 30 days in a table row: a bar a day, a day with an outage in the warning tone. */
export const MiniDays = ({ days, shown = null }: DaysProps) => (
  <span aria-hidden="true" className="inline-flex gap-0.5 align-middle">
    {days.map(({ state }, day) => (
      <span
        className={`h-4 w-1 rounded-[1px] ${DAY_CLASS[state]} ${ringed(day, shown)}`}
        key={DAY_IDS[day]}
      />
    ))}
  </span>
);

/**
 * The last 30 days across the width they have, `30 days ago` at the left and `Today` at the right.
 * `className` sets the bars' height.
 */
export const DayStrip = ({
  className,
  days,
  shown = null,
}: DaysProps & { className: string }) => (
  <div aria-hidden="true">
    <div
      className={`grid grid-cols-[repeat(30,minmax(0,1fr))] gap-[3px] ${className}`}
    >
      {days.map(({ state }, day) => (
        <span
          className={`rounded-[1px] ${DAY_CLASS[state]} ${ringed(day, shown)}`}
          key={DAY_IDS[day]}
        />
      ))}
    </div>
    <div className="text-soft mt-1.5 flex justify-between text-xs">
      <span>30 days ago</span>
      <span>Today</span>
    </div>
  </div>
);
