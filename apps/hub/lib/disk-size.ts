const MB = 1e6;
const TENTH_OF_GB = 1e8;
const GB = 1e9;
const HUNDRED_GB = 1e11;
const TB = 1e12;
const TENTHS = 10;

type Rounding = (value: number) => number;

const sized = (bytes: number, round: Rounding) => {
  if (bytes === 0) {
    return "0 GB";
  }

  if (bytes < TENTH_OF_GB) {
    return `${round(bytes / MB)} MB`;
  }

  if (bytes < HUNDRED_GB) {
    return `${round((bytes * TENTHS) / GB) / TENTHS} GB`;
  }

  return bytes < TB
    ? `${round(bytes / GB)} GB`
    : `${round((bytes * TENTHS) / TB) / TENTHS} TB`;
};

/**
 * Bytes that come back, such as `19.3 GB`. It is rounded down, so that it never says more than the
 * truth, and less than a megabyte is said as that, since a zero would read as nothing.
 */
export const roomText = (bytes: number) =>
  bytes > 0 && bytes < MB ? "under 1 MB" : sized(bytes, Math.floor);

/** How big something on a disk is, to the nearest, in the units {@link roomText} counts in. */
export const sizeText = (bytes: number) => sized(bytes, Math.round);
