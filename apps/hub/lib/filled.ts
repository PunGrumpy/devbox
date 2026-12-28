import { startTransition, useCallback, useEffect, useState } from "react";

const ROW_PX = 45;
const MORE = 12;
const EVERY = Number.POSITIVE_INFINITY;

const onFirstScreen = () =>
  "innerHeight" in globalThis ? Math.ceil(window.innerHeight / ROW_PX) : EVERY;

/**
 * The part of `items` that is drawn so far: the first screen at once, then a few more each time the
 * page has a moment, until every one is there. So a long list shows at once, and find in page, the
 * keyboard and a screen reader still have all of it. Another `list`, as a search or a filter makes,
 * starts over, unless as many items as it has are drawn already. Another `order` always does, since
 * that is less work than moving every one. The first screen reaches at least the item at `reach`,
 * for a page that puts a person back on it. `all` draws the rest now.
 */
export const useFilled = <Item>(
  items: readonly Item[],
  list: string,
  { order = "", reach = 0 } = {}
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

  return { all, isWhole, shown: isWhole ? items : items.slice(0, drawn) };
};
