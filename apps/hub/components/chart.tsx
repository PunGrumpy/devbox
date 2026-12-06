import type { ReactNode } from "react";

import { ChartPeek } from "@/components/popover";
import { TallStrip } from "@/components/strip";
import { bandPath, linePath, stepPaths } from "@/lib/chart";
import type { Scale, Series } from "@/lib/chart";
import type { BarState, Level } from "@/lib/machines";
import { centerOf } from "@/lib/popover";
import type { Layout } from "@/lib/popover";
import type { Readout } from "@/lib/readout";
import type { UsageBucket } from "@/lib/usage";

const TOP = 8;
const HEIGHT = 138;
const WIDTH = 1000;
const GUTTER = "1.5rem";
const TIMES = ["24h", "18h", "12h", "6h", "now"];

const scaleOf = (max: number) =>
  ({ height: HEIGHT, min: 0, width: WIDTH, max }) satisfies Scale;

const yOf = (value: number, max: number) => TOP + (1 - value / max) * HEIGHT;

const ticksOf = (max: number) =>
  Number.isInteger(max / 2) ? [0, max / 2, max] : [0, max];

interface TimesProps {
  gutter: string;
  times?: readonly string[];
}

const Times = ({ gutter, times = TIMES }: TimesProps) =>
  times.map((time, index) => (
    <span
      aria-hidden="true"
      className="absolute bottom-0"
      key={time}
      style={{
        left: `calc(${gutter} + ${index} * (100% - ${gutter} - 1.5rem) / ${times.length - 1})`,
      }}
    >
      {time}
    </span>
  ));

const BOX = "text-muted relative h-42 text-[11px] leading-none tabular-nums";

interface FrameProps {
  children: ReactNode;
  label: string;
  layout: Layout;
  mark?: (shown: number | null) => ReactNode;
  max: number;
  readouts: readonly Readout[];
  rest?: number | null;
  times?: readonly string[];
}

interface GuideProps {
  count: number;
  layout: Layout;
  shown: number | null;
}

const Guide = ({ count, layout, shown }: GuideProps) =>
  shown === null ? null : (
    <line
      className="stroke-ink/40"
      strokeWidth={1}
      vectorEffect="non-scaling-stroke"
      x1={centerOf(shown, count, layout) * WIDTH}
      x2={centerOf(shown, count, layout) * WIDTH}
      y1={0}
      y2={HEIGHT}
    />
  );

const HALF = 0.5;

const Mark = ({ at, children }: { at: number; children: ReactNode }) => (
  <span
    aria-hidden="true"
    className={`bg-surface text-soft pointer-events-none absolute top-0 rounded-sm px-1 py-0.5 whitespace-nowrap ${at > HALF ? "-ml-1 -translate-x-full" : "ml-1"}`}
    style={{ left: `${at * 100}%` }}
  >
    {children}
  </span>
);

const Frame = ({
  children,
  label,
  layout,
  mark,
  max,
  readouts,
  rest = null,
  times,
}: FrameProps) => (
  <figure className={BOX}>
    {ticksOf(max).map((tick) => (
      <div aria-hidden="true" key={tick}>
        <span
          className="bg-rule-half absolute right-0 h-px"
          style={{ left: GUTTER, top: yOf(tick, max) }}
        />
        <span
          className="absolute left-0 -translate-y-1/2"
          style={{ top: yOf(tick, max) }}
        >
          {tick}
        </span>
      </div>
    ))}
    <ChartPeek
      className="absolute rounded-sm"
      label={label}
      layout={layout}
      readouts={readouts}
      style={{
        height: HEIGHT,
        left: GUTTER,
        top: TOP,
        width: `calc(100% - ${GUTTER} - 0.25rem)`,
      }}
    >
      {(shown) => {
        const guided = shown ?? rest;

        return (
          <>
            <svg
              aria-hidden="true"
              className="block size-full overflow-visible"
              preserveAspectRatio="none"
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            >
              {children}
              <Guide count={readouts.length} layout={layout} shown={guided} />
            </svg>
            {mark === undefined || guided === null ? null : (
              <Mark at={centerOf(guided, readouts.length, layout)}>
                {mark(shown)}
              </Mark>
            )}
          </>
        );
      }}
    </ChartPeek>
    <Times gutter={GUTTER} times={times} />
  </figure>
);

interface StripChartProps {
  bars: readonly BarState[];
  label: string;
  readouts: readonly Readout[];
}

export const StripChart = ({ bars, label, readouts }: StripChartProps) => (
  <figure className={BOX}>
    <ChartPeek
      className="absolute inset-x-0 rounded-sm"
      label={label}
      readouts={readouts}
      style={{ height: HEIGHT, top: TOP }}
    >
      {(shown) => <TallStrip bars={bars} shown={shown} />}
    </ChartPeek>
    <Times gutter="0px" />
  </figure>
);

const STROKE = {
  fill: "none",
  strokeLinejoin: "round",
  strokeWidth: 1.5,
  vectorEffect: "non-scaling-stroke",
} as const;

interface StepChartProps {
  label: string;
  max: number;
  readouts: readonly Readout[];
  values: Series;
}

export const StepChart = ({ label, max, readouts, values }: StepChartProps) => {
  const { area, line } = stepPaths(values, scaleOf(max));

  return (
    <Frame label={label} layout="bars" max={max} readouts={readouts}>
      <path
        className="fill-[color-mix(in_srgb,var(--accent)_9%,transparent)]"
        d={area}
      />
      <path className="stroke-accent" d={line} {...STROKE} />
    </Frame>
  );
};

export interface Band {
  className: string;
  name: string;
  values: Series;
}

interface LineChartProps {
  bands: readonly Band[];
  label: string;
  max: number;
  readouts: readonly Readout[];
}

export const LineChart = ({ bands, label, max, readouts }: LineChartProps) => (
  <Frame label={label} layout="points" max={max} readouts={readouts}>
    {bands.map(({ className, name, values }) => (
      <path
        className={className}
        d={linePath(values, scaleOf(max))}
        key={name}
        {...STROKE}
      />
    ))}
  </Frame>
);

export const Legend = ({ bands }: { bands: readonly Band[] }) => (
  <ul aria-hidden="true" className="text-soft ml-auto flex gap-3">
    {bands.map(({ className, name }) => (
      <li className="flex items-center gap-[5px]" key={name}>
        <svg aria-hidden="true" className="h-0.5 w-2" viewBox="0 0 8 2">
          <path className={className} d="M0 1H8" strokeWidth="2" />
        </svg>
        {name}
      </li>
    ))}
  </ul>
);

const TONE = {
  high: "text-destructive",
  ok: "text-soft",
  warning: "text-accent",
} satisfies Record<Level, string>;

interface UsageChartProps {
  buckets: readonly (UsageBucket | null)[];
  label: string;
  /** The level of the newest sample, which colours the line. */
  level: Level;
  mark: (shown: number | null) => ReactNode;
  max: number;
  /** The bucket that holds the span's peak, which the guide marks while nothing is hovered. */
  peak: number | null;
  readouts: readonly Readout[];
  /** What the axis says under the chart, evenly apart, oldest first: the day's hours unless given. */
  times?: readonly string[];
}

/** A reading over a span: each bucket's mean as the line, with a band up to its peak. */
export const UsageChart = ({
  buckets,
  label,
  level,
  mark,
  max,
  peak,
  readouts,
  times,
}: UsageChartProps) => {
  const scale = scaleOf(max);
  const average = buckets.map((bucket) => bucket?.average ?? null);
  const highest = buckets.map((bucket) => bucket?.peak ?? null);

  return (
    <Frame
      label={label}
      layout="points"
      mark={mark}
      max={max}
      readouts={readouts}
      rest={peak}
      times={times}
    >
      <g className={TONE[level]}>
        <path
          className="fill-[color-mix(in_srgb,currentColor_9%,transparent)]"
          d={bandPath(average, highest, scale)}
        />
        <path
          className="stroke-current"
          d={linePath(average, scale)}
          strokeLinecap="round"
          {...STROKE}
        />
      </g>
    </Frame>
  );
};

const SPARK_WIDTH = 100;
const SPARK_HEIGHT = 20;

interface SparklineProps {
  level: Level;
  values: Series;
}

const SPARK_SPAN = 20;

/**
 * A reading's day as a bare line under its number, with no axis and nothing to hover. Its scale
 * fits the day's own range, at least 20 points tall, so a climb shows and a wobble stays flat.
 */
export const Sparkline = ({ level, values }: SparklineProps) => {
  const known = values.filter((value) => value !== null);
  const low = Math.min(...known);
  const high = Math.max(...known);
  const span = Math.max(SPARK_SPAN, high - low);
  const min = (low + high - span) / 2;

  return (
    <svg
      aria-hidden="true"
      className={`mt-1.5 block h-5 w-full basis-full overflow-visible ${TONE[level]}`}
      preserveAspectRatio="none"
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
    >
      <path
        className="stroke-current"
        d={linePath(values, {
          height: SPARK_HEIGHT,
          max: min + span,
          width: SPARK_WIDTH,
          min,
        })}
        {...STROKE}
      />
    </svg>
  );
};
