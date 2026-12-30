import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

/** The ids that tie a tab to the panel it shows. */
export const tabIdsOf = (base: string, tab: string) => ({
  panel: `${base}-${tab}-panel`,
  tab: `${base}-${tab}`,
});

/** The id of what one place of a machine, a project or a database shows. A page has one of each. */
export const placeIdOf = (place: string) => `place-${place}`;

/** Gives focus to a place that the page itself went to, since the button that led there went with its own. */
export const focusPlace = (place: string) => {
  document
    .querySelector<HTMLElement>(`#${CSS.escape(placeIdOf(place))}`)
    ?.focus({ preventScroll: true });
};

type Block = RefObject<HTMLDivElement | null>;

const isStuck = (block: HTMLElement | null): block is HTMLElement =>
  block !== null && getComputedStyle(block).position === "sticky";

const gapUnder = (blocks: readonly Block[], panel: string) => {
  const below = blocks
    .map(({ current }) => current)
    .find(isStuck)
    ?.getBoundingClientRect().bottom;

  const top = document
    .querySelector(`#${CSS.escape(panel)}`)
    ?.getBoundingClientRect().top;

  return below === undefined || top === undefined ? null : top - below;
};

/**
 * Keeps the page from jumping when another panel takes the place of the one under what stays stuck:
 * the new one starts right under `top`, or under `bar` where that is the one that sticks.
 */
export const useKeepPlace = (panel: string, top: Block, bar: Block) => {
  const atRest = useRef<number | null>(null);

  useLayoutEffect(() => {
    const gap = gapUnder([top, bar], panel);

    if (gap !== null && atRest.current !== null && gap < atRest.current) {
      window.scrollBy(0, gap - atRest.current);
    }
  }, [bar, panel, top]);

  useEffect(() => {
    atRest.current = gapUnder([top, bar], panel);
  }, [bar, panel, top]);
};

const stuckBottom = (blocks: readonly (HTMLElement | null)[]) => {
  const block = blocks.find(isStuck);

  return block === undefined
    ? null
    : Number(getComputedStyle(block).top.replace(/px$/u, "")) +
        block.offsetHeight;
};

/**
 * Keeps a scroll-padding-top as tall as what stays stuck to the top, so focus never lands under it,
 * and `--stuck` says the same to a list that sticks below it.
 */
export const useScrollPadding = (top: Block, bar: Block) => {
  useLayoutEffect(() => {
    const root = document.documentElement;

    const place = () => {
      const bottom = stuckBottom([top.current, bar.current]);

      root.style.scrollPaddingTop = bottom === null ? "" : `${bottom}px`;
      root.style.setProperty("--stuck", bottom === null ? "" : `${bottom}px`);
    };

    place();
    const observer = new ResizeObserver(place);

    for (const block of [top.current, bar.current]) {
      if (block !== null) {
        observer.observe(block);
      }
    }

    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = "";
      root.style.removeProperty("--stuck");
    };
  }, [top, bar]);
};
