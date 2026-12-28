let isDue = false;

/**
 * Starts every working dot on the page on one clock, for a mark that has just come to show some. A
 * browser wakes the page each time a dot starts its turn over, so dots that each came at their own
 * moment would wake it for each one, all the time.
 */
export const workInStep = () => {
  if (isDue || !("getAnimations" in document)) {
    return;
  }

  isDue = true;
  requestAnimationFrame(() => {
    isDue = false;

    for (const animation of document.getAnimations()) {
      if (
        animation instanceof CSSAnimation &&
        animation.animationName === "working" &&
        animation.startTime !== 0
      ) {
        animation.startTime = 0;
      }
    }
  });
};
