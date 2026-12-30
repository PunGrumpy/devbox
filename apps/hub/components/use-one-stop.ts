import { useState } from "react";
import type { KeyboardEvent } from "react";

import { stopAfter } from "@/lib/one-stop";
import type { Stop } from "@/lib/one-stop";

const isPlain = ({
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
}: KeyboardEvent<HTMLElement>) => !altKey && !ctrlKey && !metaKey && !shiftKey;

const onKeyDownCapture = (event: KeyboardEvent<HTMLElement>) => {
  const { currentTarget, key, target } = event;

  const stop =
    target instanceof HTMLElement
      ? target.closest<HTMLElement>("[data-stop]")
      : null;

  if (
    stop === null ||
    !isPlain(event) ||
    stop.getAttribute("aria-expanded") === "true"
  ) {
    return;
  }

  const stops = [...currentTarget.querySelectorAll<HTMLElement>("[data-stop]")];

  const next = stopAfter(
    key,
    stops.map((each) => each.getBoundingClientRect()),
    stops.indexOf(stop)
  );

  if (next !== null) {
    event.preventDefault();
    event.stopPropagation();
    stops[next]?.focus();
  }
};

/**
 * Makes the buttons of a list one stop for Tab, which the arrow keys, Home and End move between. Each
 * button takes what `stopAt` gives for its key. An open menu keeps its own keys.
 */
export const useOneStop = (keys: readonly string[]) => {
  const [last, setLast] = useState<string | null>(null);
  const current = last !== null && keys.includes(last) ? last : keys[0];

  return {
    onKeyDownCapture,
    stopAt: (key: string) =>
      ({
        "data-stop": key,
        onFocus: () => {
          setLast(key);
        },
        tabIndex: key === current ? 0 : -1,
      }) satisfies Stop,
  };
};

/** What makes a button of the list one of its stops, by the button's key. */
export type StopAt = (key: string) => Stop;
