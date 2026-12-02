import type { ReactNode } from "react";

import { ChartPeek } from "@/components/popover";
import { TallStrip } from "@/components/strip";
import { linePath, stepPaths } from "@/lib/chart";
import type { Scale, Series } from "@/lib/chart";
import type { BarState } from "@/lib/machines";
import { centerOf } from "@/lib/popover";
import type { Layout } from "@/lib/popover";
import type { Readout } from "@/lib/readout";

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

const Times = ({ gutter }: { gutter: string }) =>
  TIMES.map((time, index) => (
    <span
      aria-hidden="true"
      className="absolute bottom-0"
      key={time}
      style={{
        left: `calc(${gutter} + ${index} * (100% - ${gutter} - 1.5rem) / 4)`,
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
  max: number;
  readouts: readonly Readout[];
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

const Frame = ({ children, label, layout, max, readouts }: FrameProps) => (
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
      {(shown) => (
        <svg
          aria-hidden="true"
          className="block size-full overflow-visible"
          preserveAspectRatio="none"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        >
          {children}
          <Guide count={readouts.length} layout={layout} shown={shown} />
        </svg>
      )}
    </ChartPeek>
    <Times gutter={GUTTER} />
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
