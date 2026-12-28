import { useEffect, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

/** The ids that tie a tab to the panel it shows. */
export const tabIdsOf = (base: string, tab: string) => ({
  panel: `${base}-${tab}-panel`,
  tab: `${base}-${tab}`,
});

const gapUnder = (bar: HTMLElement | null, panel: string) => {
  const below = bar?.getBoundingClientRect().bottom;

  const top = document
    .querySelector(`#${CSS.escape(panel)}`)
    ?.getBoundingClientRect().top;

  return below === undefined || top === undefined ? null : top - below;
};

/**
 * Keeps the page from jumping under the tab list when another tab takes the panel's place: with the
 * list stuck to the top, the new panel starts right under it. The ref goes on what holds the list.
 */
export const useKeepPlace = (panel: string) => {
  const bar = useRef<HTMLDivElement>(null);
  const atRest = useRef<number | null>(null);

  useLayoutEffect(() => {
    const gap = gapUnder(bar.current, panel);

    if (gap !== null && atRest.current !== null && gap < atRest.current) {
      window.scrollBy(0, gap - atRest.current);
    }
  }, [panel]);

  useEffect(() => {
    atRest.current = gapUnder(bar.current, panel);
  }, [panel]);

  return bar;
};

const stuckBottom = (blocks: readonly (HTMLElement | null)[]) => {
  for (const block of blocks) {
    const style = block === null ? null : getComputedStyle(block);

    if (block !== null && style?.position === "sticky") {
      return Number(style.top.replace(/px$/u, "")) + block.offsetHeight;
    }
  }

  return null;
};

/**
 * Keeps a scroll-padding-top as tall as what stays stuck to the top, so focus never lands under it,
 * and `--stuck` says the same to a list that sticks below it.
 */
export const useScrollPadding = (
  top: RefObject<HTMLDivElement | null>,
  bar: RefObject<HTMLDivElement | null>
) => {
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
