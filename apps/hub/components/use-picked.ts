import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { FocusEvent, RefObject } from "react";

import { giveFocusBack, isFocusFree, isFocusLost } from "@/lib/page-focus";
import { router } from "@/lib/route";
import type { StageControl } from "@/lib/stage";
import type { Form } from "@/lib/topology-map";

const BESIDE = 12;

const placeOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-thing="${CSS.escape(id)}"]`);

/** Moves the least that shows the row of `id`: the map, or on a phone the page. */
export const showPlace = (
  id: string,
  stage: StageControl | null,
  isGlide = true
) => {
  const place = placeOf(id);

  if (stage === null) {
    place?.scrollIntoView({ block: "nearest" });
  } else if (place !== null) {
    stage.show(place, isGlide);
  }
};

/**
 * Keeps focus on a thing whose row another card takes over, as when a machine among many is drawn
 * whole. The browser drops focus with the old row, so the map notes which thing had it.
 */
export const useKeptPlace = () => {
  const held = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (held.current !== null && isFocusLost()) {
      giveFocusBack(placeOf(held.current));
    }
  });

  return {
    onBlur: useCallback(({ relatedTarget }: FocusEvent) => {
      if (relatedTarget !== null) {
        held.current = null;
      }
    }, []),
    onFocus: useCallback(({ target }: FocusEvent) => {
      held.current =
        target instanceof HTMLElement ? (target.dataset.thing ?? null) : null;
    }, []),
  };
};

interface Picked {
  /** The thing or the way in that is picked, by id, or null. */
  readonly id: string | null;
  /** The machine that it is on, by id, or null for a way in. */
  readonly on: string | null;
}

/**
 * Moves the map and the focus with what a person picks. A pick shows its row beside the panel and
 * gives the panel focus. Escape lets go of it, and its row has focus again, or its machine's where
 * that row is gone.
 */
export const usePicked = (
  { id, on }: Picked,
  { control, form }: { control: RefObject<StageControl | null>; form: Form }
) => {
  const spot = useRef<HTMLElement>(null);
  const last = useRef<Picked | undefined>(undefined);

  useLayoutEffect(() => {
    const panel = spot.current;

    control.current?.coverWith(
      {
        bottom:
          form === "narrow" && panel !== null ? panel.offsetHeight + BESIDE : 0,
        right:
          form === "wide" && panel !== null ? panel.offsetWidth + BESIDE : 0,
      },
      last.current !== undefined
    );
  });

  useEffect(() => {
    const before = last.current;
    last.current = { id, on };

    if (id !== null) {
      showPlace(id, control.current, before !== undefined);
    }

    if (before === undefined) {
      return;
    }

    if (id !== null) {
      spot.current?.focus({ preventScroll: true });
    } else if (before.id !== null && isFocusFree()) {
      const back =
        placeOf(before.id) ?? (before.on === null ? null : placeOf(before.on));

      back?.focus({ preventScroll: form !== "phone" });
    }
  }, [control, form, id, on]);

  const isPicked = id !== null;

  useEffect(() => {
    if (!isPicked) {
      return () => null;
    }

    const onKey = ({ defaultPrevented, key, target }: KeyboardEvent) => {
      const isOnMap =
        target instanceof Element && target.matches("main :not(input)");

      if (key === "Escape" && !defaultPrevented && isOnMap) {
        router.navigate({ kind: "topology" });
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [isPicked]);

  return spot;
};
