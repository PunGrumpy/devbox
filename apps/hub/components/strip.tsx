import { DAYS } from "@/lib/uptime";
import type { DayState, UptimeDay } from "@/lib/uptime";

const ringed = (bar: number, shown: number | null) =>
  bar === shown ? "outline outline-offset-1 outline-fg" : "";

const DAY_IDS = Array.from({ length: DAYS }, (_, day) => `day-${day}`);

const DAY_CLASS = {
  down: "bg-severity-warning",
  none: "shadow-[inset_0_-1px_0_var(--line)]",
  up: "bg-muted/35",
} satisfies Record<DayState, string>;

interface DaysProps {
  days: readonly Pick<UptimeDay, "state">[];
  /** The day a popover reads out, marked with a ring, or null. */
  shown?: number | null;
}

const BAR = 4;
const STEP = BAR + 1;
const TALL = 16;
const WIDE = DAYS * STEP - 1;

const MARKS = [
  { className: "fill-muted/35", from: 0, state: "up" },
  { className: "fill-severity-warning", from: 0, state: "down" },
  { className: "fill-line", from: TALL - 1, state: "none" },
] as const satisfies readonly {
  className: string;
  from: number;
  state: DayState;
}[];

const barsOf = (
  days: DaysProps["days"],
  { from, state }: (typeof MARKS)[number]
) =>
  days
    .map((day, at) =>
      day.state === state ? `M${at * STEP} ${from}h${BAR}V${TALL}h-${BAR}z` : ""
    )
    .join("");

/**
 * The last 30 days in a table row: a bar a day, a day with an outage in the warning tone. One path
 * draws every bar of a tone, because a box for each would be a third of what a long table lays out.
 */
export const MiniDays = ({ days, shown = null }: DaysProps) => (
  <span aria-hidden="true" className="inline-flex align-middle">
    <svg
      aria-hidden="true"
      className="overflow-visible [shape-rendering:crispEdges]"
      height={TALL}
      viewBox={`0 0 ${WIDE} ${TALL}`}
      width={WIDE}
    >
      {MARKS.map((mark) => {
        const bars = barsOf(days, mark);

        return bars === "" ? null : (
          <path className={mark.className} d={bars} key={mark.state} />
        );
      })}
      {shown === null ? null : (
        <rect
          className="stroke-fg fill-none"
          height={TALL + 3}
          width={BAR + 3}
          x={shown * STEP - 1.5}
          y={-1.5}
        />
      )}
    </svg>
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
      className={`grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1 ${className}`}
    >
      {days.map(({ state }, day) => (
        <span
          className={`rounded-xs ${DAY_CLASS[state]} ${ringed(day, shown)}`}
          key={DAY_IDS[day]}
        />
      ))}
    </div>
    <div className="text-muted mt-2 flex justify-between text-xs">
      <span>30 days ago</span>
      <span>Today</span>
    </div>
  </div>
);
