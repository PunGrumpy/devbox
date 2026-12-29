import { createContext, use, useEffect, useMemo, useRef } from "react";
import type { FocusEvent, PointerEvent } from "react";

import type { Camera } from "@/components/use-looking";
import { factoryLook } from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";
import type { Target } from "@/world/engine/sight";

const SOON_MS = 1200;
const AFTER_TOUCH_MS = 4000;

/** What a person does in the panel of the look, for the world beside it to follow. */
export interface Hands {
  /** The person is no longer at what the camera went to. */
  readonly leave: () => void;
  /** Keeps `look`. With the keys, changes of the same `step` that follow one another are one to Undo. */
  readonly pick: (look: FactoryLook, step: string) => void;
  /** Has the camera go to `target` whenever it is sent nowhere else, or with null no longer. */
  readonly rest: (target: Target | null) => void;
  readonly show: (target: Target | null) => void;
}

const HandsContext = createContext<Hands | null>(null);

export const HandsProvider = HandsContext.Provider;

export const useHands = () => {
  const hands = use(HandsContext);

  if (hands === null) {
    throw new Error("This is in no panel of the look.");
  }

  return hands;
};

/**
 * What a part of the panel needs on it, for the camera to go back once a person is done there. The part
 * takes the keyboard itself where what had that is gone, so that the next key changes nothing.
 */
export const usePart = () => {
  const { leave } = useHands();
  const hasKeys = useRef(false);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (hasKeys.current && document.activeElement === document.body) {
      ref.current?.focus({ preventScroll: true });
    }
  });

  return {
    ref,
    tabIndex: -1,
    onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
      if (!currentTarget.contains(relatedTarget)) {
        hasKeys.current = false;
        leave();
      }
    },
    onFocus: () => {
      hasKeys.current = true;
    },
    onPointerLeave: ({ pointerType }: PointerEvent<HTMLElement>) => {
      if (pointerType === "mouse") {
        leave();
      }
    },
  };
};

/**
 * The hands of a person in the panel, whose `on` goes on the panel itself. The camera stays with the
 * keys for as long as those are at a thing, and with a finger it comes back by itself, since that
 * never says that it left.
 */
export const useHandsOn = ({ go, goBackIn }: Camera) => {
  const by = useRef("keys");
  const resting = useRef<Target | null>(null);

  const hands = useMemo(
    () =>
      ({
        leave: () => {
          if (resting.current === null) {
            goBackIn(SOON_MS);
          } else {
            go(resting.current);
          }
        },
        pick: (look, step) => {
          factoryLook.choose(look, by.current === "keys" ? step : null);
        },
        rest: (target) => {
          resting.current = target;
        },
        show: (target) => {
          go(target);

          if (by.current === "touch") {
            goBackIn(AFTER_TOUCH_MS);
          }
        },
      }) satisfies Hands,
    [go, goBackIn]
  );

  const on = {
    onKeyDownCapture: () => {
      by.current = "keys";
    },
    onPointerDownCapture: ({ pointerType }: { pointerType: string }) => {
      by.current = pointerType;
    },
  };

  return { hands, on };
};
