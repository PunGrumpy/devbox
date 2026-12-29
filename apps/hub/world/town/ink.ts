const PLAIN = 2 ** 24;

const partOf = (hex: number, at: number) => Math.floor(hex / 256 ** at) % 256;

/**
 * One colour by day and another once it is dark, in one number. A plain `0xrrggbb` is the same at both,
 * so whatever takes a colour takes either.
 */
export const both = (day: number, night: number) => day + (night + 1) * PLAIN;

/** The colour of `ink` by day or once it is dark. */
export const inkAt = (ink: number, isNight: boolean) =>
  isNight && ink >= PLAIN ? Math.floor(ink / PLAIN) - 1 : ink % PLAIN;

/** Red, green and blue of a colour, each from 0 to 255. */
export const channelsOf = (hex: number) =>
  [partOf(hex, 2), partOf(hex, 1), partOf(hex, 0)] as const;

const changed = (change: (isNight: boolean, at: number) => number) => {
  const hexOf = (isNight: boolean) => {
    let hex = 0;

    for (const at of [2, 1, 0]) {
      const value = Math.round(change(isNight, at));

      hex = hex * 256 + Math.min(255, Math.max(0, value));
    }

    return hex;
  };

  const day = hexOf(false);
  const night = hexOf(true);

  return day === night ? day : both(day, night);
};

/** `ink` made lighter, by more than 1, or darker, by less. */
export const shade = (ink: number, by: number) =>
  changed((isNight, at) => partOf(inkAt(ink, isNight), at) * by);

/** The colour at `by` of the way from one to another. */
export const mix = (one: number, other: number, by: number) =>
  changed(
    (isNight, at) =>
      partOf(inkAt(one, isNight), at) * (1 - by) +
      partOf(inkAt(other, isNight), at) * by
  );

/** `hex` as CSS has it. */
export const cssOf = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;

/**
 * Red and pink, which say in every world and every tone that somebody needs you or failed, and nothing
 * else. A test holds all other colours to that.
 */
export const ALARM = { failed: 0xe3_17_3f, signal: 0xff_1f_57 };
