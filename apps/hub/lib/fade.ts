/** How wide a fade is at its widest. */
export const FADE_REM = 2.5;

const FADE_OVER_PX = 48;

const fade = (hidden: number) =>
  `${Math.min(1, Math.max(0, hidden) / FADE_OVER_PX) * FADE_REM}rem`;

type Down = Pick<Element, "clientHeight" | "scrollHeight" | "scrollTop">;

type Across = Pick<Element, "clientWidth" | "scrollLeft" | "scrollWidth">;

/**
 * How much to fade the top and the bottom of a scroller: nothing at an edge with nothing behind it,
 * growing to the whole fade as more is hidden there.
 */
export const fadesDown = ({ clientHeight, scrollHeight, scrollTop }: Down) => ({
  end: fade(scrollHeight - clientHeight - scrollTop),
  start: fade(scrollTop),
});

/** As {@link fadesDown}, for the left and the right of what scrolls sideways. */
export const fadesAcross = ({
  clientWidth,
  scrollLeft,
  scrollWidth,
}: Across) => ({
  end: fade(scrollWidth - clientWidth - scrollLeft),
  start: fade(scrollLeft),
});

/** Puts the two on the scroller, for `scroll-fade-x` or `scroll-fade-y` to draw. */
export const setFades = (
  element: HTMLElement,
  { end, start }: ReturnType<typeof fadesDown>
) => {
  element.style.setProperty("--fade-start", start);
  element.style.setProperty("--fade-end", end);
};
