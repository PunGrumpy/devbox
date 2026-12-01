export type Series = readonly (number | null)[];

export interface Scale {
  height: number;
  max: number;
  min: number;
  width: number;
}

type Point = readonly [x: number, y: number];

const PRECISION = 100;
const STEPS = [1, 2, 2.5, 3, 4, 5, 6, 8, 10];
const BASE = 10;

const round = (value: number) => Math.round(value * PRECISION) / PRECISION;

const runsOf = (values: Series, { height, max, min, width }: Scale) => {
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const span = max - min || 1;
  const runs: Point[][] = [];
  let run: Point[] = [];

  for (const [index, value] of values.entries()) {
    if (value === null || !Number.isFinite(value)) {
      run = [];
      continue;
    }

    if (run.length === 0) {
      runs.push(run);
    }

    run.push([
      round(index * step),
      round(height - ((value - min) / span) * height),
    ]);
  }

  return runs;
};

const pair = ([x, y]: Point) => `${x} ${y}`;

const stepTo = ([x, y]: Point) => `H${x}V${y}`;

export const linePath = (values: Series, scale: Scale) =>
  runsOf(values, scale)
    .map((run) => `M${run.map(pair).join("L")}`)
    .join("");

const stepRun = ([first = [0, 0], ...rest]: readonly Point[]) =>
  `M${pair(first)}${rest.map(stepTo).join("")}`;

export const stepPaths = (values: Series, scale: Scale) => {
  const runs = runsOf(values, scale);

  return {
    area: runs
      .map((run) => `${stepRun(run)}V${scale.height}H${run[0]?.[0]}Z`)
      .join(""),
    line: runs.map(stepRun).join(""),
  };
};

export const niceMax = (value: number) => {
  const half = value / 2;

  if (half <= 0) {
    return 0;
  }

  const power = BASE ** Math.floor(Math.log10(half));
  const step = STEPS.find((candidate) => candidate * power >= half) ?? BASE;

  return round(step * power * 2);
};

export const rangeOf = (series: readonly Series[]) => {
  const values = series.flat().filter((value) => value !== null);

  if (values.length === 0) {
    return null;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);

  return { max: max === min ? min + 1 : max, min };
};
