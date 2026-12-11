import { useId } from "react";

import { Legend, LineChart } from "@/components/chart";
import type { Band } from "@/components/chart";
import { EmptyCard, Frame, Panel } from "@/components/frame";
import { ChartPeek } from "@/components/popover";
import { niceMax } from "@/lib/chart";
import { latencyChart } from "@/lib/latency";
import type { latencyBands, latencyPercentiles } from "@/lib/latency";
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

interface HubLatencyProps {
  bands: ReturnType<typeof latencyBands>;
  /** What a screen reader calls the chart, naming whose latency it is. */
  label: string;
  /** What the panel says when it has no line, from `latencyNote`. */
  note: string;
  /** The middle latency over the whole day, in milliseconds, said at the right of the head. */
  p50: number | null;
  readouts: readonly Readout[];
}

/**
 * How long a machine's reports took to reach the hub over the last day, its p50, p95 and p99 as
 * lines, the legend after the title and the day's p50 at the right. With no line, one card says why.
 */
export const HubLatency = ({
  bands,
  label,
  note,
  p50,
  readouts,
}: HubLatencyProps) => {
  const lines = [
    { className: "stroke-soft", name: "p50", values: bands.p50 },
    { className: "stroke-code-property", name: "p95", values: bands.p95 },
    { className: "stroke-accent", name: "p99", values: bands.p99 },
  ] satisfies Band[];

  const max = niceMax(
    Math.max(0, ...bands.p99.filter((value) => value !== null))
  );

  if (max === 0) {
    return (
      <Frame icon="timer" title="Latency to the hub">
        <EmptyCard>{note}</EmptyCard>
      </Frame>
    );
  }

  return (
    <Panel
      icon="timer"
      meta={
        <>
          <Legend bands={lines.toReversed()} trailing={false} />
          {p50 === null ? null : (
            <span className="text-ink ml-auto tabular-nums">{`${p50} ms p50`}</span>
          )}
        </>
      }
      title="Latency to the hub"
    >
      <LineChart bands={lines} label={label} max={max} readouts={readouts} />
    </Panel>
  );
};
