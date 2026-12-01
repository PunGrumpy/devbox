const DAY_SECONDS = 86_400;

export const bucketRanges = (
  length: number,
  sampleSeconds: number,
  count: number
) => {
  const per = Math.max(1, Math.round(DAY_SECONDS / count / sampleSeconds));

  return Array.from({ length: count }, (_, bucket) => {
    const end = length - (count - 1 - bucket) * per;

    return [Math.max(0, end - per), Math.max(0, end)] as const;
  });
};
