import { SEGMENTS, TRAIL } from "@/lib/gauge";
import type { Gauge } from "@/lib/gauge";
import type { Level } from "@/lib/machines";

const LIT = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-accent",
} satisfies Record<Level, string>;

interface GaugeBarProps {
  /** Segments that share the width they are given, where the gauge fills a row; else four pixels each. */
  stretch?: boolean;
  level: Level;
  lit: number;
  segments?: number;
}

/**
 * A share as a row of upright segments, as ServerOS draws CPU: the lit ones in the colour of their
 * level, the last few at full strength and the ones before them dimmer, the rest the colour of a
 * rule. The figure beside it says the share, so the segments are hidden from screen readers.
 */
export const GaugeBar = ({
  level,
  lit,
  segments = SEGMENTS,
  stretch = false,
}: GaugeBarProps) => (
  <span aria-hidden="true" className="flex min-w-0 items-center gap-[1.5px]">
    {Array.from({ length: segments }, (_, index) => {
      const tone =
        index >= lit
          ? "bg-rule"
          : `${LIT[level]} ${index >= lit - TRAIL ? "" : "opacity-55"}`;

      return (
        <span
          className={`h-3 shrink-0 rounded-[1px] ${stretch ? "min-w-0.5 flex-1" : "w-1"} ${tone}`}
          // oxlint-disable-next-line react/no-array-index-key -- a segment is its place in the row, and the row never reorders
          key={index}
        />
      );
    })}
  </span>
);

/** A gauge and its figure, as a CPU cell shows it: the segments, then the percent at their right. */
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
