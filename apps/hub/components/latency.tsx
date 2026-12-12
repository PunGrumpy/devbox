import { Legend, LineChart } from "@/components/chart";
import type { Band } from "@/components/chart";
import { EmptyCard, Frame, Panel } from "@/components/frame";
import { niceMax } from "@/lib/chart";
import type { latencyBands, latencyPercentiles } from "@/lib/latency";
import type { Readout } from "@/lib/readout";

export interface LatencyProps {
  percentiles: ReturnType<typeof latencyPercentiles>;
  /** What each bucket's popover says, in the order of `buckets`. */
  readouts: readonly Readout[];
}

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
