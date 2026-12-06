import { useId } from "react";

import { ChartPeek } from "@/components/popover";
import { latencyChart } from "@/lib/latency";
import type { latencyPercentiles } from "@/lib/latency";
import { centerOf } from "@/lib/popover";
import type { Readout } from "@/lib/readout";

const WIDTH = 480;
const HEIGHT = 36;

export interface LatencyProps {
  buckets: readonly (number | null)[];
  percentiles: ReturnType<typeof latencyPercentiles>;
  /** What each bucket's popover says, in the order of `buckets`. */
  readouts: readonly Readout[];
}

export const Latency = ({ buckets, percentiles, readouts }: LatencyProps) => {
  const fade = useId();
  const chart = latencyChart(buckets, WIDTH, HEIGHT);

  if (percentiles === null || chart === null) {
    return null;
  }

  const guide = (shown: number) =>
    centerOf(shown, buckets.length, "bars") * WIDTH;

  return (
    <div className="mt-4">
      <div className="flex gap-3">
        <ChartPeek
          className="min-w-0 flex-1 rounded-sm"
          focusable={false}
          label="Latency to the hub over the last 24 hours"
          readouts={readouts}
        >
          {(shown) => (
            <svg
              aria-hidden="true"
              className="border-rule text-soft block h-9 w-full overflow-visible border-y"
              preserveAspectRatio="none"
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            >
              <defs>
                <linearGradient
                  gradientUnits="userSpaceOnUse"
                  id={fade}
                  x1="0"
                  x2="0"
                  y1="0"
                  y2={HEIGHT}
                >
                  <stop
                    offset="0"
                    stopColor="currentColor"
                    stopOpacity="0.18"
                  />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={chart.area} fill={`url(#${fade})`} />
              <path
                d={chart.line}
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
              {shown === null ? null : (
                <line
                  className="stroke-ink/40"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                  x1={guide(shown)}
                  x2={guide(shown)}
                  y1={0}
                  y2={HEIGHT}
                />
              )}
            </svg>
          )}
        </ChartPeek>
        <div
          aria-hidden="true"
          className="text-muted -my-2 flex flex-col justify-between text-right text-xs tabular-nums"
        >
          <span>{chart.max} ms</span>
          <span>0</span>
        </div>
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5 text-xs tabular-nums">
        {Object.entries(percentiles).map(([name, value]) => (
          <li
            className="bg-wash text-soft rounded-full px-2 py-0.5 tracking-normal"
            key={name}
          >
            <span className="text-muted">{name}</span> {value} ms
          </li>
        ))}
      </ul>
    </div>
  );
};
