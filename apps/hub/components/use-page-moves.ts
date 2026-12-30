import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from "react";
import type { RefObject } from "react";

import { hub } from "@/components/factory-hub";

interface PickedOnFloor {
  readonly isBeside: boolean;
  readonly isShown: boolean;
  readonly key: string | null;
  readonly list: RefObject<HTMLElement | null>;
  readonly onHidden: () => void;
}

/** Brings the row of what was picked on the floor in view, though a filter had left it out. */
export const useRowInView = ({
  isBeside,
  isShown,
  key,
  list,
  onHidden,
}: PickedOnFloor) => {
  const bring = useEffectEvent((wanted: string) => {
    if (!isShown) {
      onHidden();
    }

    if (isBeside) {
      list.current
        ?.querySelector(`[data-row="${CSS.escape(wanted)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
  });

  useEffect(() => {
    if (key !== null) {
      bring(key);
    }
  }, [key]);
};

/** Has the page where it was once the look is chosen. Gives what to call before a person starts on that. */
export const useWayBack = (
  page: RefObject<HTMLElement | null>,
  isLooking: boolean
) => {
  const from = useRef(0);
  const wasLooking = useRef(isLooking);

  useEffect(() => {
    if (wasLooking.current && !isLooking) {
      window.scrollTo(0, from.current);
      page.current
        ?.querySelector<HTMLElement>("[data-look], [data-again]")
        ?.focus();
    }

    wasLooking.current = isLooking;
  }, [isLooking, page]);

  return useCallback(() => {
    if (!isLooking) {
      from.current = window.scrollY;
    }
  }, [isLooking]);
};

const focusPlace = (page: HTMLElement | null, id: string) => {
  page
    ?.querySelector<HTMLElement>(`[data-place="${CSS.escape(id)}"]`)
    ?.focus({ preventScroll: true });
};

/**
 * Keeps a person where they were on the way to a place and back. Where the parts stand one over the
 * other the floor comes to the top with it, and on the way back the page is where it was before. The
 * keyboard goes back to the name of the place.
 */
export const useNearPlace = (
  page: RefObject<HTMLElement | null>,
  place: string | null,
  isBeside: boolean
) => {
  const from = useRef(0);
  const last = useRef(place);

  const change = useEffectEvent((was: string | null, now: string | null) => {
    if (was === null && !isBeside) {
      from.current = window.scrollY;
      window.scrollTo(0, 0);
    }

    if (was !== null && now === null) {
      if (!isBeside) {
        window.scrollTo(0, from.current);
      }

      if (hub().goneFocus() !== null) {
        focusPlace(page.current, was);
      }
    }
  });

  useLayoutEffect(() => {
    if (last.current !== place) {
      change(last.current, place);
      last.current = place;
    }
  }, [place]);
};
