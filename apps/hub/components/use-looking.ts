import { useCallback, useMemo, useRef, useState } from "react";

import type { Target } from "@/world/engine/sight";

/** What sends the camera of the world to what a person changes in it, and back again. */
export interface Camera {
  /** Goes to `target`, or with null back to where all is in view, and stays there. */
  readonly go: (target: Target | null) => void;
  /** Goes back after `ms`, unless it is sent somewhere before that. */
  readonly goBackIn: (ms: number) => void;
}

/**
 * What the panel of the look and the world beside it say to each other: where the panel sends the
 * camera, and what a person pressed in the world for the panel to go to.
 */
export const useLooking = () => {
  const [visit, setVisit] = useState<Target | null>(null);
  const [asked, setAsked] = useState<Target | null>(null);
  const going = useRef<ReturnType<typeof setTimeout>>(undefined);

  const go = useCallback((target: Target | null) => {
    clearTimeout(going.current);
    setVisit(target);
  }, []);

  const goBackIn = useCallback((ms: number) => {
    clearTimeout(going.current);
    going.current = setTimeout(() => {
      setVisit(null);
    }, ms);
  }, []);

  const camera = useMemo(
    () => ({ go, goBackIn }) satisfies Camera,
    [go, goBackIn]
  );

  return { asked, camera, setAsked, visit };
};
