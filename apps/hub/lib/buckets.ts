const DAY_SECONDS = 86_400;

/** How many samples one of `count` buckets holds, when the buckets together cover a day. */
export const bucketSize = (sampleSeconds: number, count: number) =>
  Math.max(1, Math.round(DAY_SECONDS / count / sampleSeconds));

export const bucketRanges = (
  length: number,
  sampleSeconds: number,
  count: number
) => {
  const per = bucketSize(sampleSeconds, count);

  return Array.from({ length: count }, (_, bucket) => {
    const end = length - (count - 1 - bucket) * per;

    return [Math.max(0, end - per), Math.max(0, end)] as const;
  });
};
