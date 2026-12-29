import { useEffect } from "react";
import type { RefObject, UIEvent } from "react";

import { fadesDown, setFades } from "@/lib/fade";

const fadeEnds = (box: HTMLElement) => {
  setFades(box, fadesDown(box));
};

/**
 * Keeps the two fades of a `scroll-fade-y` as wide as what is hidden there asks for, while it
 * scrolls and while it or what it holds changes its size. Returns what the scroller does on a scroll.
 */
export const useFades = (scroller: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const box = scroller.current;

    if (box === null) {
      return () => null;
    }

    const observer = new ResizeObserver(() => {
      fadeEnds(box);
    });

    for (const part of [box, box.firstElementChild]) {
      if (part !== null) {
        observer.observe(part);
      }
    }

    return () => {
      observer.disconnect();
    };
  }, [scroller]);

  return (event: UIEvent<HTMLElement>) => {
    fadeEnds(event.currentTarget);
  };
};
