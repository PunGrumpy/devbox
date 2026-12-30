const MOST_LETTERS = 8;
const FEWEST_LETTERS = 3;
const letters = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * Whether the end of a text can be all that tells it from the next one: a text of one word, such as
 * a name, an address or a path, and a text whose last word has a digit. A sentence reads better cut
 * at its end, and text that runs from right to left is cut at its start already.
 */
export const tellsByEnd = (text: string) =>
  /^\S+$|\d\S{0,20}$/u.test(text) &&
  !/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text);

const startsOf = (text: string) =>
  [...letters.segment(text)]
    .slice(-MOST_LETTERS)
    .map(({ index }) => index)
    .slice(0, 1 - FEWEST_LETTERS);

interface Room {
  /** How wide the text is from this letter on. */
  readonly from: (start: number) => number;
  /** How wide the box is. */
  readonly room: number;
  /** How wide the whole text is. */
  readonly whole: number;
}

/**
 * The end of `text` to keep in sight in a box of this width, and how wide it is: eight letters, or
 * fewer where they would take more than half of the box. `null` for a text that fits, and for one
 * whose end says nothing.
 */
export const endIn = (text: string, { from, room, whole }: Room) => {
  if (whole <= room || !tellsByEnd(text)) {
    return null;
  }

  for (const start of startsOf(text)) {
    const width = from(start);

    if (width > 0 && width * 2 <= room) {
      return { end: text.slice(start), width };
    }
  }

  return null;
};

const textsIn = (holder: Element) => {
  const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
  const found: Text[] = [];

  while (walker.nextNode() !== null) {
    if (walker.currentNode instanceof Text) {
      found.push(walker.currentNode);
    }
  }

  return found;
};

/** The text a letter of the whole is in, and where in it: a name found by a search is cut into parts. */
export const partAt = <Part extends { readonly length: number }>(
  parts: readonly Part[],
  start: number
) => {
  let left = start;

  for (const part of parts) {
    if (left < part.length) {
      return { at: left, part };
    }

    left -= part.length;
  }

  return null;
};

const fitOf = (box: HTMLElement) => {
  const holder = box.firstElementChild;
  const parts = holder === null ? [] : textsIn(holder);
  const last = parts.at(-1);
  const text = parts.map(({ data }) => data).join("");

  if (holder === null || last === undefined || text !== box.textContent) {
    return null;
  }

  const range = document.createRange();

  return endIn(text, {
    from: (start) => {
      const found = partAt(parts, start);

      if (found === null) {
        return 0;
      }

      range.setStart(found.part, found.at);
      range.setEnd(last, last.length);

      return range.getBoundingClientRect().width;
    },
    room: box.clientWidth,
    whole: holder.scrollWidth,
  });
};

const texts = new WeakMap<HTMLElement, string>();

const fit = (boxes: readonly HTMLElement[]) => {
  const fits = boxes.map((box) => ({ box, found: fitOf(box) }));

  for (const { box, found } of fits) {
    texts.set(box, box.textContent);

    if (found === null) {
      delete box.dataset.end;
      box.style.removeProperty("--end");
    } else {
      box.dataset.end = found.end;
      box.style.setProperty("--end", `${found.width}px`);
    }
  }
};

let watch: ResizeObserver | null = null;

/**
 * Keeps the last letters of the text in `box` in sight while the text is too long for it, as
 * `core-prod-…0001.corp`, so two names that differ at their end stay apart. The text itself stays
 * whole for a screen reader, for a copy and for a search of the page. The box keeps its size, so
 * nothing on the page moves.
 */
export const keepEnd = (box: HTMLElement) => {
  watch ??= new ResizeObserver((entries) => {
    fit(
      entries.flatMap(({ target }) =>
        target instanceof HTMLElement ? [target] : []
      )
    );
  });

  const watching = watch;
  watching.observe(box);

  return () => {
    watching.unobserve(box);
  };
};

/** Looks at `box` again after a render that gave it other text. */
export const keepNewEnd = (box: HTMLElement) => {
  if (texts.has(box) && texts.get(box) !== box.textContent) {
    watch?.unobserve(box);
    watch?.observe(box);
  }
};
