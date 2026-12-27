import { useEffect } from "react";

import { chordStep, isTakenElsewhere, keyOf } from "@/lib/chords";
import type { Chord } from "@/lib/chords";
import { router } from "@/lib/route";
import { toggleSide } from "@/lib/view";

/** Folds the sidebar away and back. */
export const FOLD_KEY = "[";

const SIDEBAR_SHOWS = "(min-width: 60rem) and (pointer: fine)";

/** Takes the keys that lead to a page and the one that folds the sidebar, all over the window. */
export const useChords = () => {
  useEffect(() => {
    let chord: Chord = null;

    const onKey = (event: KeyboardEvent) => {
      if (isTakenElsewhere(event)) {
        chord = null;

        return;
      }

      const key = keyOf(event);

      if (key === FOLD_KEY && matchMedia(SIDEBAR_SHOWS).matches) {
        event.preventDefault();
        toggleSide();
      }

      const step = chordStep(chord, key, event.timeStamp);
      ({ chord } = step);

      if (step.to !== null) {
        event.preventDefault();
        router.navigate(step.to);
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);
};
