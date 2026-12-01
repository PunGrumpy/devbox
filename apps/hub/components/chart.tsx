import type { PropsWithChildren } from "react";

import { TallStrip } from "@/components/strip";
import { linePath, stepPaths } from "@/lib/chart";
import type { Scale, Series } from "@/lib/chart";
import type { BarState } from "@/lib/machines";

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

interface FrameProps extends PropsWithChildren {
  label: string;
  max: number;
}

const Frame = ({ children, label, max }: FrameProps) => (
  <figure aria-label={label} className={BOX}>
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
    <svg
      aria-hidden="true"
      className="absolute overflow-visible"
      preserveAspectRatio="none"
      style={{
        height: HEIGHT,
        left: GUTTER,
        top: TOP,
        width: `calc(100% - ${GUTTER} - 0.25rem)`,
      }}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      {children}
    </svg>
    <Times gutter={GUTTER} />
  </figure>
);

interface StripChartProps {
  bars: readonly BarState[];
  label: string;
}

export const StripChart = ({ bars, label }: StripChartProps) => (
  <figure aria-label={label} className={BOX}>
    <div className="absolute inset-x-0" style={{ height: HEIGHT, top: TOP }}>
      <TallStrip bars={bars} />
    </div>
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
  values: Series;
}

export const StepChart = ({ label, max, values }: StepChartProps) => {
  const { area, line } = stepPaths(values, scaleOf(max));

  return (
    <Frame label={label} max={max}>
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
}

export const LineChart = ({ bands, label, max }: LineChartProps) => (
  <Frame label={label} max={max}>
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
