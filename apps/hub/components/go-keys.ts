import { useEffect } from "react";

import { followInput } from "@/lib/by-key";
import {
  chordStep,
  FOLD_KEY,
  isTakenElsewhere,
  keyOf,
  NEW_KEY,
} from "@/lib/chords";
import type { Chord } from "@/lib/chords";
import { router } from "@/lib/route";
import { toggleSide } from "@/lib/side";

const SIDEBAR_SHOWS = "(min-width: 60rem) and (pointer: fine)";

/**
 * Takes the keys that lead to a page and the one that folds the sidebar, all over the window, and
 * notes that a key was pressed, since nothing moves for one.
 */
export const useChords = () => {
  useEffect(followInput, []);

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

const HELD_MS = 15_000;

type Held = Pick<
  KeyboardEvent,
  "code" | "ctrlKey" | "key" | "metaKey" | "timeStamp"
>;

let held: Held | null = null;

const isFresh = (pressed: Held | null, at: number) =>
  pressed !== null && at - pressed.timeStamp < HELD_MS;

const isEarly = (event: KeyboardEvent) =>
  event.metaKey || event.ctrlKey
    ? keyOf(event) === "k"
    : ["/", NEW_KEY].includes(keyOf(event)) && !isTakenElsewhere(event);

/**
 * Holds the key that opens search or the New menu while the page still loads, for
 * {@link useHeldKey}. The first one counts, since what follows it is typed for what it opens, and
 * Escape lets it go.
 */
export const useEarlyKey = () => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        held = null;
      } else if (isEarly(event)) {
        event.preventDefault();
        held = isFresh(held, event.timeStamp) ? held : event;
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);
};

/**
 * Presses the key held while the page loaded once the page is there to take it. One pressed long
 * ago is let go, since nobody still waits for it.
 */
export const useHeldKey = () => {
  useEffect(() => {
    const pressed = held;
    held = null;

    if (pressed !== null && isFresh(pressed, performance.now())) {
      const { code, ctrlKey, key, metaKey } = pressed;

      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          code,
          ctrlKey,
          key,
          metaKey,
        })
      );
    }
  }, []);
};
