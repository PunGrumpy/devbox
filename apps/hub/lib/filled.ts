import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

const ROW_PX = 45;
const AROUND = 12;
const CALM_MS = 500;

const onFirstScreen = () =>
  "innerHeight" in globalThis
    ? Math.ceil(window.innerHeight / ROW_PX)
    : Number.POSITIVE_INFINITY;

interface FilledOptions<Item> {
  isTall?: (item: Item) => boolean;
  list?: string;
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
const NOT_TALL = () => false;

type Part = readonly [from: number, to: number];

const joined = ([from, to]: Part, [start, end]: Part) => {
  const touches = start <= to && end >= from;

  return [
    touches ? Math.min(from, start) : start,
    touches ? Math.max(to, end) : end,
  ] satisfies Part;
};

const press = { isRunning: false };

const onPrint = (tell: () => void) => {
  const turn = (isRunning: boolean) => () => {
    press.isRunning = isRunning;
    tell();
  };

  const [begin, end] = [turn(true), turn(false)];

  window.addEventListener("beforeprint", begin);
  window.addEventListener("afterprint", end);

  return () => {
    window.removeEventListener("beforeprint", begin);
    window.removeEventListener("afterprint", end);
  };
};

const isPrinting = () => press.isRunning;
const isServerPrinting = () => false;

/**
 * Draws a long list in two goes: at once the first screen and what is around the item at `reach`,
 * where a page puts a person back, and then every other item, giving way to whatever the person does
 * meanwhile. On a slow computer the clock and each poll would start that second go over, so after
 * half a second it gives way no more. `ListRows` keeps the room of the ones to come, and asks with
 * `show` for those the person has scrolled to. An item that `isTall` is drawn at once, since it has
 * more height than the room kept for it. A list that had every one keeps to that however it is
 * sorted, searched or filtered, unless `list` is another, as what a search finds is.
 *
 * A table is as wide in each column as its widest row, so one that came late would move the columns
 * under a person who reads. `widest` is those of the rows not drawn yet, by the room their `words`
 * take.
 */
export const useFilled = <Item>(
  items: readonly Item[],
  {
    isTall = NOT_TALL,
    list = "",
    reach = -1,
    words = NO_WORDS,
  }: FilledOptions<Item> = {}
) => {
  const first = useMemo(() => onFirstScreen(), []);
  const [whole, setWhole] = useState<string | null>(null);

  const [near, setNear] = useState<Part>(() =>
    reach === -1 ? [0, 0] : [reach - AROUND, reach + AROUND]
  );

  const isPrinted = useSyncExternalStore(onPrint, isPrinting, isServerPrinting);
  const isWhole = isPrinted || whole === list || first >= items.length;

  const show = useCallback((from: number, to: number) => {
    setNear((before) => joined(before, [from, to]));
  }, []);

  useEffect(() => {
    if (isWhole) {
      return () => null;
    }

    const soon = setTimeout(() => {
      startTransition(() => {
        setWhole(list);
      });
    }, 0);

    const late = setTimeout(() => {
      setWhole(list);
    }, CALM_MS);

    return () => {
      clearTimeout(soon);
      clearTimeout(late);
    };
  }, [isWhole, list]);

  const isDrawn = (item: Item, index: number) =>
    index < first || (index >= near[0] && index < near[1]) || isTall(item);

  const left = new Map(
    isWhole
      ? []
      : items.flatMap((item, index) =>
          isDrawn(item, index) ? [] : [[item, index] as const]
        )
  );

  const wide = isWhole ? new Set<Item>() : widestOf(items, words);

  return {
    items,
    left,
    show,
    widest: [...left.keys()].filter((item) => wide.has(item)),
  };
};

/** What `useFilled` gives: every item, and by its place in the list each that is not drawn yet. */
export type Filled<Item> = ReturnType<typeof useFilled<Item>>;
