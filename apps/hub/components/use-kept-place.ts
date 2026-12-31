import { useLayoutEffect, useRef } from "react";

interface Place {
  readonly row: string;
  readonly top: number;
}

const rowsIn = (box: HTMLElement) => [
  ...box.querySelectorAll<HTMLElement>("[data-row]"),
];

const nameOf = (row: Element | null | undefined) =>
  row instanceof HTMLElement ? (row.dataset.row ?? null) : null;

/**
 * Keeps the row a person reads where it is in the box that scrolls, whatever comes or goes above it:
 * the one under the pointer, else the one with the keyboard, else the first in view. A new `query`
 * starts at the top.
 *
 * A focus scrolls the box before its `scroll` event, and what the focus renders comes between the two,
 * so a box of the same height that stands elsewhere was scrolled and is left there.
 */
export const useKeptPlace = (query: string) => {
  const box = useRef<HTMLDivElement>(null);
  const places = useRef<readonly Place[]>([]);
  const under = useRef<string | null>(null);
  const last = useRef(query);
  const noted = useRef({ height: 0, top: 0 });

  const note = () => {
    const panel = box.current;

    if (panel === null) {
      return;
    }

    noted.current = { height: panel.scrollHeight, top: panel.scrollTop };

    const { bottom, top } = panel.getBoundingClientRect();
    const own = nameOf(document.activeElement?.closest("[data-row]"));

    const rank = (row: string) => {
      if (row === under.current) {
        return 0;
      }

      return row === own ? 1 : 2;
    };

    places.current = rowsIn(panel)
      .flatMap((each) => {
        const at = each.getBoundingClientRect();
        const row = nameOf(each);

        return row !== null && at.bottom > top && at.top < bottom
          ? [{ row, top: at.top - top }]
          : [];
      })
      .toSorted((a, b) => rank(a.row) - rank(b.row));
  };

  useLayoutEffect(() => {
    const panel = box.current;

    const isScrolled =
      panel?.scrollHeight === noted.current.height &&
      panel.scrollTop !== noted.current.top;

    if (panel !== null && last.current !== query) {
      panel.scrollTop = 0;
    } else if (panel !== null && !isScrolled) {
      const now = new Map(rowsIn(panel).map((row) => [nameOf(row), row]));
      const kept = places.current.find(({ row }) => now.has(row));
      const at = now.get(kept?.row ?? null)?.getBoundingClientRect().top;

      if (kept !== undefined && at !== undefined) {
        panel.scrollTop += at - panel.getBoundingClientRect().top - kept.top;
      }
    }

    last.current = query;
    note();
  });

  return {
    box,
    onScroll: note,
    onPointerLeave: () => {
      under.current = null;
      note();
    },
    onPointerMove: ({ target }: { readonly target: EventTarget }) => {
      under.current =
        target instanceof Element ? nameOf(target.closest("[data-row]")) : null;
    },
  };
};
