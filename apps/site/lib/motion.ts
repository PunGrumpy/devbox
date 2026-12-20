import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

const subscribe = (changed: () => void) => {
  const query = window.matchMedia(QUERY);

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
    () => window.matchMedia(QUERY).matches,
    () => true
  );
