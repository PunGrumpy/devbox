import { useEffect, useEffectEvent } from "react";

import { hub } from "@/components/factory-hub";

/**
 * Does what `actFor` has for a key of the page, or nothing where it has null. A key that is typed, or
 * that is for what is open over the page, is not the page's.
 */
export const usePageKeys = (actFor: (key: string) => (() => void) | null) => {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const { isTakenElsewhere, keyOf } = hub();
    const act = actFor(keyOf(event));

    if (act !== null && !event.repeat && !isTakenElsewhere(event)) {
      event.preventDefault();
      act();
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
};
