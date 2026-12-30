import { useCallback, useSyncExternalStore } from "react";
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

/** Whether `place` fills the screen, and what has it do so. An iPhone cannot have a part of a page do that. */
export const useFullScreen = (place: RefObject<HTMLElement | null>) => {
  const canFill = useSyncExternalStore(follow, canNow, no);
  const isFull = useSyncExternalStore(follow, isFullNow, no);

  const toggle = useCallback(() => {
    const asked = isFullNow()
      ? document.exitFullscreen()
      : place.current?.requestFullscreen();

    void asked?.catch(reportError);
  }, [place]);

  return { canFill, isFull, toggle };
};
