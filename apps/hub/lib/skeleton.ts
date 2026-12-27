/** How many letters name each row, for a list of a few rows and for one that fills the screen. */
export const FEW = [10, 7, 12, 6, 9] as const;

export const MANY = [...FEW, 14, 5, 11, 13, 8] as const;

/** Fades a list row by row, since only the hub knows how many there are. */
export const fadeAt = (index: number, count: number) => ({
  opacity: 1 - index / count,
});
