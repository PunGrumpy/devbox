const NAME = "search";

/**
 * Grows `from` into `to` as one shape. Closing is the shorter of the two, since the page behind
 * is what the person wants next.
 */
export const morph = async (
  from: HTMLElement,
  to: HTMLElement,
  way: "close" | "open",
  swap: () => void
) => {
  if (
    !("startViewTransition" in document) ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    swap();

    return;
  }

  from.style.viewTransitionName = NAME;
  document.documentElement.dataset.morph = way;

  const transition = document.startViewTransition(() => {
    from.style.viewTransitionName = "";
    to.style.viewTransitionName = NAME;
    swap();
  });

  try {
    await transition.finished;
  } finally {
    to.style.viewTransitionName = "";
    delete document.documentElement.dataset.morph;
  }
};
