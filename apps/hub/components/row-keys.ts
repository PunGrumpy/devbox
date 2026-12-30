import { useEffect, useLayoutEffect, useRef } from "react";

import { isTakenElsewhere, keyOf } from "@/lib/chords";
import type { Filled } from "@/lib/filled";
import { rowAfter } from "@/lib/table";

const ROW = "[data-line], tr";
const PLACES = "[data-line], [data-gap], tbody:not([inert]) > tr";
const LEAD = ".line-lead";
const BESIDE_LEAD = `${LEAD}, ${LEAD} ~ *`;

/** What opens a row, or null for a row that leads nowhere. */
export const leadOf = (row: Element | undefined) =>
  row?.querySelector<HTMLElement>(LEAD) ?? null;

const placesIn = (holder: Element) =>
  [...holder.querySelectorAll<HTMLElement>(PLACES)].flatMap((place) =>
    Array.from({ length: Number(place.dataset.gap ?? 1) }, () => place)
  );

const isGap = (place: HTMLElement | undefined) =>
  place?.dataset.gap !== undefined;

const stopNear = (
  places: readonly HTMLElement[],
  wanted: number,
  own: number
) => {
  const isStop = (at: number) =>
    isGap(places[at]) || leadOf(places[at]) !== null;

  const at = [...places.keys()];
  const ahead = at.slice(wanted).find(isStop);
  const behind = at.slice(0, wanted + 1).findLast(isStop);
  const [first, second] = wanted > own ? [ahead, behind] : [behind, ahead];

  return first ?? second ?? null;
};

export type Show = Filled<unknown>["show"];

/**
 * Moves the focus between the rows of what the returned ref is given to, a list of `Lines`, a
 * `FlushTable` or the two sides of Home. J and K do from anywhere on the page, and the arrows, Home,
 * End and the Page keys from a row's lead or what stands beside it. A row that is not drawn yet is, by
 * `show`, which a list that draws all of its rows does without.
 */
export const useRowKeys = (show?: Show) => {
  const holder = useRef<HTMLDivElement>(null);
  const wanted = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (holder.current !== null && wanted.current !== null) {
      leadOf(placesIn(holder.current)[wanted.current])?.focus();
      wanted.current = null;
    }
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { current } = holder;
      const { target } = event;

      if (
        current === null ||
        event.shiftKey ||
        !(target instanceof Element) ||
        isTakenElsewhere(event)
      ) {
        return;
      }

      const letter = keyOf(event);
      const isLetter = letter === "j" || letter === "k";

      if (!isLetter && !target.matches(BESIDE_LEAD)) {
        return;
      }

      const places = placesIn(current);
      const row = target.closest<HTMLElement>(ROW);
      const own = row === null ? -1 : places.indexOf(row);

      const next = rowAfter(isLetter ? letter : event.key, own, places.length);

      const stop = next === null ? null : stopNear(places, next, own);

      if (stop === null) {
        return;
      }

      event.preventDefault();

      if (isGap(places[stop])) {
        wanted.current = stop;
        show?.(stop, stop + 1);
      } else {
        leadOf(places[stop])?.focus();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [show]);

  return holder;
};
