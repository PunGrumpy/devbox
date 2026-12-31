import {
  useCallback,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

const follow = (onChange: () => void) => {
  document.addEventListener("fullscreenchange", onChange);

  return () => {
    document.removeEventListener("fullscreenchange", onChange);
  };
};

const isFullNow = () => (document.fullscreenElement ?? null) !== null;
const canNow = () => document.fullscreenEnabled;
const no = () => false;

const BUTTON = "[data-fills]";

/**
 * Whether `place` fills the screen, and what has it do so. An iPhone cannot have a part of a page do that.
 * The button for the way in and the one for the way out are never there both, so the keyboard goes from
 * the one to the other. Each has `data-fills`.
 */
export const useFullScreen = (place: RefObject<HTMLElement | null>) => {
  const canFill = useSyncExternalStore(follow, canNow, no);
  const isFull = useSyncExternalStore(follow, isFullNow, no);

  const wasFull = useRef(isFull);

  useLayoutEffect(() => {
    if (wasFull.current === isFull) {
      return;
    }

    wasFull.current = isFull;

    if (isFull || document.activeElement === document.body) {
      place.current
        ?.querySelector<HTMLElement>(BUTTON)
        ?.focus({ preventScroll: true });
    }
  }, [isFull, place]);

  const toggle = useCallback(() => {
    const asked = isFullNow()
      ? document.exitFullscreen()
      : place.current?.requestFullscreen();

    void asked?.catch(reportError);
  }, [place]);

  return { canFill, isFull, toggle };
};
