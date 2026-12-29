import { FADE_REM } from "@/lib/fade";

const FOCUS_RING_PX = 8;

type Span = Pick<DOMRectReadOnly, "left" | "right">;

/** How far to scroll sideways for all of `stop` to be in `clear`, or its start where it is the wider. */
export const shiftInto = (stop: Span, clear: Span) => {
  const fromStart = stop.left - clear.left;

  return fromStart < 0
    ? fromStart
    : Math.min(fromStart, Math.max(0, stop.right - clear.right));
};

const staysPut = (element: Element) =>
  getComputedStyle(element).position === "sticky";

const isHeld = (stop: Element, table: HTMLElement) => {
  for (
    let at: Element | null = stop;
    at !== null && at !== table;
    at = at.parentElement
  ) {
    if (staysPut(at)) {
      return true;
    }
  }

  return false;
};

/**
 * Scrolls `table` sideways until `stop`, where the keyboard has just come to, stands clear of the
 * columns pinned at its edges and of the fades. A browser scrolls only to what is out of the
 * scroller altogether, so it leaves the keyboard on a button that a pinned column covers.
 */
export const bringClear = (table: HTMLElement, stop: Element) => {
  if (isHeld(stop, table)) {
    return;
  }

  const { fontSize } = getComputedStyle(document.documentElement);
  const fade = FADE_REM * Number(fontSize.replace("px", ""));
  const edges = table.getBoundingClientRect();
  const own = stop.closest("td, th");
  let left = edges.left + fade;
  let right = edges.right - fade;

  for (const cell of own?.parentElement?.children ?? []) {
    if (own !== null && staysPut(cell)) {
      const pinned = cell.getBoundingClientRect();

      if (
        cell.compareDocumentPosition(own) === Node.DOCUMENT_POSITION_FOLLOWING
      ) {
        left = Math.max(left, pinned.right + FOCUS_RING_PX);
      } else {
        right = pinned.left - fade;
      }
    }
  }

  table.scrollLeft += shiftInto(stop.getBoundingClientRect(), { left, right });
};
