import { SEGMENTS, TRAIL } from "@/lib/gauge";
import type { Gauge } from "@/lib/gauge";
import type { Level } from "@/lib/machines";

const LIT = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-severity-warning",
} satisfies Record<Level, string>;

interface GaugeBarProps {
  level: Level;
  lit: number;
}

const GaugeBar = ({ level, lit }: GaugeBarProps) => (
  <span
    aria-hidden="true"
    className="hidden min-w-0 items-center gap-[1.5px] @lg:flex"
  >
    {Array.from({ length: SEGMENTS }, (_, index) => {
      const tone =
        index >= lit
          ? "bg-rule"
          : `${LIT[level]} ${index >= lit - TRAIL ? "" : "opacity-55"}`;

      return (
        <span
          className={`h-3 w-1 shrink-0 rounded-[1px] ${tone}`}
          // oxlint-disable-next-line react/no-array-index-key -- a segment is its place in the row, and the row never reorders
          key={index}
        />
      );
    })}
  </span>
);

/** A gauge and its figure, as a CPU cell shows it: the segments, then the percent at their right. In a narrow table the percent stands alone. */
export const GaugeCell = ({ gauge }: { gauge: Gauge }) => (
  <span className="inline-flex items-center gap-2.5">
    <GaugeBar level={gauge.level} lit={gauge.lit} />
    <span
      className={`w-10 shrink-0 text-right text-xs tabular-nums ${gauge.level === "high" ? "text-destructive" : "text-soft"}`}
    >
      <span aria-hidden="true">{gauge.text}</span>
      <span className="sr-only">{gauge.said}</span>
    </span>
  </span>
);
