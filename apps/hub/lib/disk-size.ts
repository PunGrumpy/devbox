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

/**
 * What is used of a disk and how big it is, in {@link sizeText}'s units. `used` leaves its unit out
 * where `total` says the same one, as in `314` and `500 GB`, and keeps it where they differ, as in
 * `910 GB` and `2 TB`.
 */
export const usedParts = (disk: {
  readonly total: number;
  readonly used: number;
}) => {
  const total = sizeText(disk.total);
  const used = sizeText(disk.used);
  const unit = total.slice(total.lastIndexOf(" "));

  return {
    total,
    used: used.endsWith(unit) ? used.slice(0, -unit.length) : used,
  };
};

/** How much of a disk is used and how big it is: `314 of 500 GB`. */
export const usedText = (disk: Parameters<typeof usedParts>[0]) => {
  const { total, used } = usedParts(disk);

  return `${used} of ${total}`;
};
