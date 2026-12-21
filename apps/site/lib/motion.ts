import { useSyncExternalStore } from "react";

/** The media query for a person who asks for less motion. */
export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const subscribe = (changed: () => void) => {
  const query = window.matchMedia(REDUCED_MOTION);

  query.addEventListener("change", changed);

  return () => {
    query.removeEventListener("change", changed);
  };
};

/**
 * True when the person asks for less motion. The page's HTML is built without a browser, so it
 * starts as true there: the still picture is what shows before script runs.
 */
export const useReducedMotion = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => true
  );
