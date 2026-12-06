const DAY_SECONDS = 86_400;

/** How many samples one of `count` buckets holds, when the buckets together cover `spanSeconds`. */
export const bucketSize = (
  sampleSeconds: number,
  count: number,
  spanSeconds = DAY_SECONDS
) => Math.max(1, Math.round(spanSeconds / count / sampleSeconds));

export const bucketRanges = (
  length: number,
  sampleSeconds: number,
  count: number,
  spanSeconds = DAY_SECONDS
) => {
  const per = bucketSize(sampleSeconds, count, spanSeconds);

  return Array.from({ length: count }, (_, bucket) => {
    const end = length - (count - 1 - bucket) * per;

    return [Math.max(0, end - per), Math.max(0, end)] as const;
  });
};
