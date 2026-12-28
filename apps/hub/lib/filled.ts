import { startTransition, useCallback, useEffect, useState } from "react";

const ROW_PX = 45;
const MORE = 12;
const EVERY = Number.POSITIVE_INFINITY;

const onFirstScreen = () =>
  "innerHeight" in globalThis ? Math.ceil(window.innerHeight / ROW_PX) : EVERY;

interface FilledOptions<Item> {
  order?: string;
  reach?: number;
  words?: (item: Item) => readonly string[];
}

const NARROW = /[ .,:'()|/fijlrt1-]/gu;
const WIDE = /[mwA-Z@%•]/gu;

const roomOf = (text: string) =>
  text.length -
  (text.match(NARROW)?.length ?? 0) / 2 +
  (text.match(WIDE)?.length ?? 0) / 3;

const widestOf = <Item>(
  items: readonly Item[],
  words: (item: Item) => readonly string[]
) => {
  const widest: { item: Item; room: number }[] = [];

  for (const item of items) {
    for (const [column, text] of words(item).entries()) {
      const room = roomOf(text);

      if (room > (widest[column]?.room ?? 0)) {
        widest[column] = { item, room };
      }
    }
  }

  return new Set(widest.map(({ item }) => item));
};

const NO_WORDS = () => [];

/**
 * The part of `items` that is drawn so far: the first screen at once, then a few more each time the
 * page has a moment, until every one is there. So a long list shows at once, and find in page, the
 * keyboard and a screen reader still have all of it. Another `list`, as a search or a filter makes,
 * starts over, unless as many items as it has are drawn already. Another `order` always does, since
 * that is less work than moving every one. The first screen reaches at least the item at `reach`,
 * for a page that puts a person back on it. `all` draws the rest now.
 *
 * A table is as wide in each column as its widest row, so one that came late would move the columns
 * under a person who reads. `widest` is those of the rows not drawn yet, by the room their
 * `words` take, for `WidestRows` to hold their room.
 */
export const useFilled = <Item>(
  items: readonly Item[],
  list: string,
  { order = "", reach = 0, words = NO_WORDS }: FilledOptions<Item> = {}
) => {
  const count = items.length;

  const [filled, setFilled] = useState(() => ({
    count,
    list,
    order,
    drawn: Math.max(onFirstScreen(), reach + MORE),
  }));

  if (filled.list !== list || filled.order !== order) {
    const isDrawn =
      filled.order === order && count <= Math.min(filled.count, filled.drawn);

    setFilled({
      count,
      list,
      order,
      drawn: isDrawn ? EVERY : onFirstScreen(),
    });
  }

  const { drawn } = filled;
  const isWhole = drawn >= count;

  const draw = useCallback((upTo: number) => {
    setFilled((before) => ({ ...before, drawn: upTo }));
  }, []);

  useEffect(() => {
    if (isWhole) {
      return () => null;
    }

    const soon = setTimeout(() => {
      startTransition(() => {
        draw(drawn + MORE);
      });
    }, 0);

    return () => {
      clearTimeout(soon);
    };
  }, [draw, drawn, isWhole]);

  const all = useCallback(() => {
    draw(EVERY);
  }, [draw]);

  if (isWhole) {
    return { all, isWhole, shown: items, widest: [] };
  }

  const wide = widestOf(items, words);

  return {
    all,
    isWhole,
    shown: items.slice(0, drawn),
    widest: items.slice(drawn).filter((item) => wide.has(item)),
  };
};
