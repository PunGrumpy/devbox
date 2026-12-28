const OPEN = "inset(0 round 0.75rem)";

const EASE = "cubic-bezier(0.2, 0.9, 0.3, 1)";

const OPEN_MS = 200;

const CLOSE_MS = 150;

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const fieldClip = (panel: HTMLElement, field: HTMLElement) => {
  const outer = panel.getBoundingClientRect();
  const inner = field.getBoundingClientRect();

  return `inset(${inner.top - outer.top}px ${outer.right - inner.right}px ${outer.bottom - inner.bottom}px ${inner.left - outer.left}px round 0.75rem)`;
};

/** Ends an `unfold` or a `fold` where it is, with the panel open. A `fold` it ends says it did not get there. */
export const stop = (panel: HTMLElement) => {
  for (const animation of panel.getAnimations({ subtree: true })) {
    animation.cancel();
  }
};

/**
 * Uncovers an open `panel` from the `field` it lies over, so the field looks to grow into it, and
 * fades the page behind it. Nothing is redrawn on the way, so a `fold` may turn it back at any point.
 */
export const unfold = (panel: HTMLElement, field: HTMLElement) => {
  if (still()) {
    return;
  }

  const timing = { duration: OPEN_MS, easing: EASE };

  panel.animate({ clipPath: [fieldClip(panel, field), OPEN] }, timing);
  panel.animate(
    { opacity: [0, 1] },
    { ...timing, pseudoElement: "::backdrop" }
  );
};

/**
 * Covers `panel` back down to `field` from wherever an `unfold` has got to, quicker than it opened,
 * and says whether it got there. It does not where another `fold` took over from it.
 */
export const fold = async (panel: HTMLElement, field: HTMLElement) => {
  if (still()) {
    return true;
  }

  const from = getComputedStyle(panel).clipPath;

  const timing = {
    duration: CLOSE_MS,
    easing: EASE,
    fill: "forwards",
  } as const;

  stop(panel);
  panel.animate(
    { opacity: [1, 0] },
    { ...timing, pseudoElement: "::backdrop" }
  );

  const covering = panel.animate(
    { clipPath: [from === "none" ? OPEN : from, fieldClip(panel, field)] },
    timing
  );

  try {
    await covering.finished;
  } catch {
    return false;
  }

  stop(panel);

  return true;
};
