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

const runsOf = (
  values: Series,
  { height, max, min, width }: Scale,
  slots: number
) => {
  const step = slots > 0 ? width / slots : 0;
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

/**
 * A line through the values, with the first on the left edge and the last on the right one. A
 * value with a gap on both sides is a line of no length, which a round cap draws as a dot.
 */
export const linePath = (values: Series, scale: Scale) =>
  runsOf(values, scale, values.length - 1)
    .map(
      (run) =>
        `M${(run.length === 1 ? [...run, ...run] : run).map(pair).join("L")}`
    )
    .join("");

/**
 * The area between two lines laid out as `linePath` lays them, `low` under `high`. `high` has a
 * value wherever `low` does, so a gap in one is a gap in both and breaks the area there.
 */
export const bandPath = (low: Series, high: Series, scale: Scale) => {
  const highs = runsOf(high, scale, high.length - 1);

  return runsOf(low, scale, low.length - 1)
    .map(
      (run, index) =>
        `M${[...run, ...(highs[index] ?? []).toReversed()].map(pair).join("L")}Z`
    )
    .join("");
};

/**
 * Steps that give each value an equal slot of the width and hold it across the whole slot, the
 * last one included, with the area under them.
 */
export const stepPaths = (values: Series, scale: Scale) => {
  const slot = values.length > 0 ? scale.width / values.length : 0;

  const runs = runsOf(values, scale, values.length).map(
    ([first = [0, 0], ...rest]) => {
      const end = rest.at(-1) ?? first;

      return {
        left: first[0],
        line: `M${pair(first)}${rest.map(stepTo).join("")}H${round(end[0] + slot)}`,
      };
    }
  );

  return {
    area: runs
      .map(({ left, line }) => `${line}V${scale.height}H${left}Z`)
      .join(""),
    line: runs.map(({ line }) => line).join(""),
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
