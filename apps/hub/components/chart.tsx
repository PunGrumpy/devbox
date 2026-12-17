import { ChartPeek } from "@/components/popover";
import { bandPath, linePath } from "@/lib/chart";
import type { Scale } from "@/lib/chart";
import type { Level } from "@/lib/machines";
import { centerOf } from "@/lib/popover";
import type { Readout } from "@/lib/readout";
import type { UsageBucket } from "@/lib/usage";

const WIDTH = 1000;
const HEIGHT = 220;
const PERCENT = 100;

const TONE = {
  high: "text-destructive",
  ok: "text-soft",
  warning: "text-severity-warning",
} satisfies Record<Level, string>;

interface UsageChartProps {
  buckets: readonly (UsageBucket | null)[];
  label: string;
  /** The level of the newest sample, which colours the line. */
  level: Level;
  max: number;
  readouts: readonly Readout[];
  /** Writes a value of the scale in the reading's unit. */
  say: (value: number) => string;
  /** What the axis says under the chart, evenly apart, oldest first. */
  times: readonly string[];
}

/**
 * A reading over a span, as wide as it is given: each bucket's mean as the line, with a band up to
 * its peak, over a scale that says its middle and its top inside the plot.
 */
export const UsageChart = ({
  buckets,
  label,
  level,
  max,
  readouts,
  say,
  times,
}: UsageChartProps) => {
  const scale = { max, height: HEIGHT, min: 0, width: WIDTH } satisfies Scale;
  const average = buckets.map((bucket) => bucket?.average ?? null);
  const peak = buckets.map((bucket) => bucket?.peak ?? null);

  return (
    <figure className="text-soft text-xs tabular-nums">
      <div className="relative h-55">
        {[max, max / 2, 0].map((tick) => (
          <div
            aria-hidden="true"
            className="border-rule-half absolute inset-x-0 border-t"
            key={tick}
            style={{ top: `${(1 - tick / max) * PERCENT}%` }}
          >
            {tick === 0 ? null : (
              <span className="bg-surface pointer-events-none absolute top-1 left-0 pr-1">
                {say(tick)}
              </span>
            )}
          </div>
        ))}
        <ChartPeek
          className="absolute inset-0 rounded-sm"
          label={label}
          layout="points"
          readouts={readouts}
        >
          {(shown) => (
            <>
              <svg
                aria-hidden="true"
                className={`block size-full overflow-visible ${TONE[level]}`}
                preserveAspectRatio="none"
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              >
                <path
                  className="fill-current opacity-10"
                  d={bandPath(average, peak, scale)}
                />
                <path
                  className="stroke-current"
                  d={linePath(average, scale)}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {shown === null ? null : (
                <span
                  aria-hidden="true"
                  className="bg-ink/40 absolute inset-y-0 w-px"
                  style={{
                    left: `${centerOf(shown, buckets.length, "points") * PERCENT}%`,
                  }}
                />
              )}
            </>
          )}
        </ChartPeek>
      </div>
      <div aria-hidden="true" className="mt-2 flex justify-between">
        {times.map((time) => (
          <span key={time}>{time}</span>
        ))}
      </div>
    </figure>
  );
};
