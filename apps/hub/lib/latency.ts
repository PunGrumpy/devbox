import { bucketRanges } from "@/lib/buckets";

const BUCKET_COUNT = 48;
const DAY_MIN_SAMPLES = 30;
const MEDIAN = 0.5;
const P95 = 0.95;
const P99 = 0.99;

const isFiniteNumber = (value: number | null): value is number =>
  value !== null && Number.isFinite(value);

const quantileOf = (sorted: readonly number[], quantile: number) => {
  const rank = (sorted.length - 1) * quantile;
  const low = sorted[Math.floor(rank)];
  const high = sorted[Math.ceil(rank)];

  if (low === undefined || high === undefined) {
    return null;
  }

  return low + (high - low) * (rank - Math.floor(rank));
};

const sortedAnswers = (samples: readonly (number | null)[]) =>
  samples.filter(isFiniteNumber).toSorted((a, b) => a - b);

export const latencyBands = (
  lists: readonly (readonly (number | null)[])[],
  sampleSeconds: number
) => {
  const slices = lists.map((samples) =>
    bucketRanges(samples.length, sampleSeconds, BUCKET_COUNT).map(
      ([start, end]) => samples.slice(start, end)
    )
  );

  const answers = Array.from({ length: BUCKET_COUNT }, (_, bucket) =>
    sortedAnswers(slices.flatMap((buckets) => buckets[bucket] ?? []))
  );

  const band = (quantile: number) =>
    answers.map((sorted) => quantileOf(sorted, quantile));

  return { p50: band(MEDIAN), p95: band(P95), p99: band(P99) };
};

export const latencyPercentiles = (samples: readonly (number | null)[]) => {
  const sorted = sortedAnswers(samples);

  if (sorted.length < DAY_MIN_SAMPLES) {
    return null;
  }

  const at = (quantile: number) =>
    Math.round(quantileOf(sorted, quantile) ?? 0);

  return { p50: at(MEDIAN), p95: at(P95), p99: at(P99) };
};
