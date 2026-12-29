import { useLayoutEffect, useRef } from "react";

import { hub } from "@/components/factory-hub";

const STOPS = "[data-row], [data-tab], [data-piece]";

const nameOf = ({ dataset }: HTMLElement) =>
  dataset.row ?? dataset.tab ?? dataset.piece;

/**
 * Keeps the keyboard in a list whose rows come and go with a poll, each stop of a row named by its
 * `data-row`, or by its `data-piece` where the list is drawn. Where the row that had focus went to
 * another group, focus goes with it, and where it is gone, focus goes to what stands in its place.
 * Give the ref to what holds the rows and their tabs.
 */
export const useRowFocus = <Holder extends HTMLElement>() => {
  const holder = useRef<Holder>(null);
  const before = useRef<readonly HTMLElement[]>([]);

  useLayoutEffect(() => {
    const had = before.current;

    const stops = [
      ...(holder.current?.querySelectorAll<HTMLElement>(STOPS) ?? []),
    ];

    before.current = stops;

    const left = hub().goneFocus();
    const at = left instanceof HTMLElement ? had.indexOf(left) : -1;

    if (!(left instanceof HTMLElement) || at === -1) {
      return;
    }

    const own = stops.filter((stop) => nameOf(stop) === nameOf(left));

    const next =
      own.find(({ tagName }) => tagName === left.tagName) ??
      own[0] ??
      stops[Math.min(at, stops.length - 1)];

    next?.focus({ preventScroll: true });

    if (next?.matches(":focus-visible") === true) {
      next.scrollIntoView({ block: "nearest" });
    }
  });

  return holder;
};
