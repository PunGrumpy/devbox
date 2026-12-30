import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { FocusEvent, RefObject } from "react";

import { giveFocusBack, isFocusFree, isFocusLost } from "@/lib/page-focus";
import { router } from "@/lib/route";
import type { Kept, StageControl } from "@/lib/stage";
import type { Place } from "@/lib/topology-room";
import type { Box } from "@/lib/topology-view";

const BESIDE = 12;

const MOVES = "data-moves";

const isStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isByHand = (frame: HTMLElement | null) =>
  frame?.hasAttribute(MOVES) === true;

const placeOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-thing="${CSS.escape(id)}"]`);

const CLEAR = { foot: 56, head: 24 };

const headOf = ({ documentElement }: Document) => {
  const { scrollPaddingTop } = getComputedStyle(documentElement);

  return CLEAR.head + (Number(scrollPaddingTop.replace("px", "")) || 0);
};

/**
 * Moves the page by the least that shows the first of `spots` that has room in the window, or else
 * the last of them from its top. Each is where a part of the map stands in the window, and `foot`
 * is what the panel covers there.
 */
export const rollTo = (
  spots: readonly Pick<Box, "height" | "y">[],
  { foot = 0, isGlide = false } = {}
) => {
  const end = window.innerHeight - Math.max(foot, CLEAR.foot);
  const head = headOf(document);

  const { height = 0, y = head } =
    spots.find((spot) => spot.height <= end - head) ?? spots.at(-1) ?? {};

  const over = y - head;
  const under = y + height - end;
  const top = over < 0 ? over : Math.max(0, Math.min(over, under));

  if (top !== 0) {
    window.scrollBy({
      behavior: isGlide && !isStill() ? "smooth" : "instant",
      top,
    });
  }
};

/** Moves the page of a phone by the least that shows `id`. */
export const scrollTo = (id: string) => {
  placeOf(id)?.scrollIntoView({ block: "nearest" });
};

/**
 * Keeps focus on a thing whose icon a box takes over, as when a machine among many is drawn whole.
 * The browser drops focus with the old one, so the map notes which thing had it.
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

const useMoves = (frame: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const heard = new AbortController();
    const { signal } = heard;

    const mark = (isHand: boolean) => () => {
      frame.current?.toggleAttribute(MOVES, isHand);
    };

    document.addEventListener("keydown", mark(false), {
      capture: true,
      signal,
    });
    document.addEventListener("pointerdown", mark(true), {
      capture: true,
      signal,
    });

    return () => {
      heard.abort();
    };
  }, [frame]);
};

/**
 * What had focus when a person picked `id`. A large map shows a pick a moment later, and a person
 * who went on by then keeps the focus.
 */
export const usePickedFrom = (id: string | null) => {
  const from = useRef<Element | null>(null);

  useLayoutEffect(() => {
    from.current = id === null ? null : document.activeElement;
  }, [id]);

  return from;
};

const takeFocus = (panel: HTMLElement | null, from: Element | null) => {
  if (isFocusLost() || document.activeElement === from) {
    panel?.focus({ preventScroll: true });
  }
};

interface Picked {
  /** What is picked, by id, or null. */
  readonly id: string | null;
  /** Whether an icon that says how many more there are still hides it. */
  readonly isHidden: boolean;
  /** The machine that it is on, by id, or null for what is on none. */
  readonly on: string | null;
  /** The icon or the box that stands for it on the map, or null where the map has none. */
  readonly seat: string | null;
}

interface PickedOn {
  readonly control: RefObject<StageControl | null>;
  /** The parts of the map that have to show beside the panel, or null for none. */
  readonly kept: Omit<Kept, "beside"> | null;
  readonly frame: RefObject<HTMLElement | null>;
  readonly from: RefObject<Element | null>;
  readonly place: Place;
}

const besideOf = (panel: HTMLElement | null, place: Place) =>
  place === "wide" && panel !== null ? panel.offsetWidth + BESIDE : 0;

const footOf = (panel: HTMLElement | null, place: Place) =>
  place === "narrow" && panel !== null ? panel.offsetHeight + BESIDE : 0;

/**
 * Moves the map and the focus with what a person picks. A pick shows its way beside the panel and
 * gives the panel focus. Escape lets go of it, and its icon has focus again, or its machine's where
 * that icon is gone.
 */
export const usePicked = (
  { id, isHidden, on, seat }: Picked,
  { control, frame, from, kept, place }: PickedOn
) => {
  const spot = useRef<HTMLElement>(null);
  const last = useRef<Picked | undefined>(undefined);

  const parts = useMemo(
    () => (kept === null ? null : [kept.all, kept.own]),
    [kept]
  );

  useMoves(frame);

  useLayoutEffect(() => {
    control.current?.keep(
      kept === null ? null : { ...kept, beside: besideOf(spot.current, place) },
      last.current !== undefined && isByHand(frame.current)
    );
  });

  useEffect(() => {
    const before = last.current;

    last.current = { id, isHidden, on, seat };

    const isSame = before !== undefined && before.id === id;

    if (isSame && (isHidden || !before.isHidden)) {
      return;
    }

    if (seat !== null && place === "phone") {
      scrollTo(seat);
    } else if (parts !== null && control.current !== null) {
      rollTo(parts.map(control.current.spotOf), {
        foot: footOf(spot.current, place),
        isGlide: before !== undefined && isByHand(frame.current),
      });
    }

    if (before === undefined || isSame) {
      return;
    }

    if (id !== null) {
      takeFocus(spot.current, from.current);
    } else if (before.id !== null && isFocusFree()) {
      const back =
        (before.seat === null ? null : placeOf(before.seat)) ??
        (before.on === null ? null : placeOf(before.on));

      back?.focus({ preventScroll: place !== "phone" });
    }
  }, [control, frame, from, id, isHidden, on, parts, place, seat]);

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
