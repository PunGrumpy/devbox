const TICK_MS = 1000;

/**
 * Rings once the clock on the wall reaches `at`, and returns the interval to clear before then. A
 * timeout does not do: it stands still while the computer sleeps.
 */
export const setAlarm = (at: number, ring: () => void) => {
  const ticking = setInterval(() => {
    if (Date.now() >= at) {
      clearInterval(ticking);
      ring();
    }
  }, TICK_MS);

  return ticking;
};
