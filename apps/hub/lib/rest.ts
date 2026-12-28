const MOVES =
  "(width >= 60rem) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

type Box = Pick<DOMRect, "bottom" | "height" | "top" | "width">;

const MARGIN = 120;
const WOKEN_A_FRAME = 10;

interface Browser {
  boxOf: (element: Element) => Box;
  slides: () => boolean;
  stopped: (shell: Element | null) => Promise<void>;
}

const BROWSER: Browser = {
  boxOf: (element: Element) => element.getBoundingClientRect(),
  slides: () => window.matchMedia(MOVES).matches,
  stopped: async (shell: Element | null) => {
    await Promise.allSettled(
      (shell?.getAnimations() ?? []).map(async ({ finished }) => await finished)
    );
  },
};

const SIDES = ["above", "below"] as const;

type Side = (typeof SIDES)[number];

interface Rests {
  rest: () => void;
  wake: (count: number) => boolean;
}

const sideOf = ({ bottom, height, top }: Box, margin = 0) => {
  if (height === 0) {
    return null;
  }

  if (bottom < -margin) {
    return "above" satisfies Side;
  }

  return top > window.innerHeight + margin ? ("below" satisfies Side) : null;
};

interface Widest {
  count: number;
  row: HTMLTableRowElement;
  width: number;
}

const isWider = (one: Widest, other: Widest | undefined) =>
  other === undefined ||
  one.width > other.width ||
  (one.width === other.width && one.count > other.count);

const widestIn = (
  rows: readonly HTMLTableRowElement[],
  boxOf: Browser["boxOf"]
) => {
  const widest: Widest[] = [];

  for (const row of rows) {
    for (const [column, cell] of [...row.children].entries()) {
      const [content] = cell.children;
      const width = content === undefined ? 0 : boxOf(content).width;

      const count =
        width === 0
          ? cell.querySelectorAll("*").length + cell.textContent.length
          : 0;

      const found = { count, row, width };

      if (isWider(found, widest[column])) {
        widest[column] = found;
      }
    }
  }

  return new Set(widest.map(({ row }) => row));
};

interface RestingRow {
  height: number;
  row: HTMLTableRowElement;
}

const restingTable = (
  body: HTMLTableSectionElement,
  boxOf: Browser["boxOf"]
) => {
  const rows = [...body.querySelectorAll("tr")];
  const widest = widestIn(rows, boxOf);

  const resting: Record<Side, RestingRow[]> = { above: [], below: [] };

  const wakeRows = (woken: readonly RestingRow[]) => {
    for (const { row } of woken) {
      delete row.dataset.rest;
      row.style.height = "";
    }
  };

  const place = (side: Side) => {
    const space = resting[side].findLast(({ row }) => !widest.has(row));

    if (space === undefined) {
      wakeRows(resting[side].splice(0));

      return;
    }

    let height = 0;

    for (const each of resting[side]) {
      height += each.height;
      each.row.dataset.rest = widest.has(each.row) ? "widest" : "";
    }

    space.row.dataset.rest = "space";
    space.row.style.height = `${height}px`;
  };

  return {
    rest: () => {
      const known = new Set(
        SIDES.flatMap((side) => resting[side].map(({ row }) => row))
      );

      const found = rows.flatMap((row) => {
        if (known.has(row)) {
          return [];
        }

        const box = boxOf(row);
        const side = sideOf(box);

        return side === null ? [] : [{ height: box.height, row, side }];
      });

      resting.above.unshift(
        ...found.filter(({ side }) => side === "above").toReversed()
      );

      resting.below.unshift(...found.filter(({ side }) => side === "below"));

      for (const side of SIDES) {
        place(side);
      }
    },
    wake: (count: number) => {
      for (const side of SIDES) {
        wakeRows(resting[side].splice(0, count));
        place(side);
      }

      return resting.above.length + resting.below.length > 0;
    },
  } satisfies Rests;
};

const restingList = (page: Element, boxOf: Browser["boxOf"]) => {
  const rows = [...page.querySelectorAll<HTMLElement>("li[data-rests]")];

  return {
    rest: () => {
      const boxes = rows.map((row) => ({
        box: boxOf(row),
        row,
      }));

      for (const { box, row } of boxes) {
        if (sideOf(box, MARGIN) !== null) {
          row.style.height = `${box.height}px`;
          row.style.contentVisibility = "hidden";
        }
      }
    },
    wake: () => {
      for (const row of rows) {
        row.style.height = "";
        row.style.contentVisibility = "";
      }

      return false;
    },
  };
};

let resting: Rests[] = [];
let turns = 0;

const wake = (count: number) => {
  resting = resting.filter((each) => each.wake(count));
};

const wakeAll = () => {
  wake(Number.POSITIVE_INFINITY);
};

const wakeOnKey = ({ key }: KeyboardEvent) => {
  if (key !== "[") {
    wakeAll();
  }
};

const nextFrame = async () => {
  const { promise, resolve } = Promise.withResolvers<number>();
  requestAnimationFrame(resolve);
  await promise;
};

const wakeBit = async (turn: number): Promise<void> => {
  if (turn === turns && resting.length > 0) {
    wake(WOKEN_A_FRAME);
    await nextFrame();
    await wakeBit(turn);
  }
};

/**
 * Folds or unfolds the sidebar with `move`, and leaves out of each frame what is off the screen.
 * The page lays out again as the sheet beside the sidebar grows, and in a long list most of that is
 * for rows nobody sees. They come back a few a frame once it stops, and all at once when the page
 * scrolls or a key is pressed. A list that still fills is left as it is: a gap in it would move as
 * the rows above it hand their height to one, and take the page along.
 */
export const restWhile = async (move: () => void, browser = BROWSER) => {
  const page = document.querySelector("main");

  if (page === null || !browser.slides()) {
    move();

    return;
  }

  if (resting.length === 0) {
    resting = [
      ...[
        ...page.querySelectorAll<HTMLTableSectionElement>(
          "tbody[data-rests]:not(:has([data-gap]))"
        ),
      ].map((body) => restingTable(body, browser.boxOf)),
      restingList(page, browser.boxOf),
    ];
  }

  for (const each of resting) {
    each.rest();
  }

  window.addEventListener("wheel", wakeAll, { once: true, passive: true });
  window.addEventListener("pointerdown", wakeAll, { once: true });
  window.addEventListener("keydown", wakeOnKey, true);

  turns += 1;
  const turn = turns;
  move();
  await nextFrame();

  await browser.stopped(page.parentElement);
  await wakeBit(turn);

  if (turn === turns) {
    window.removeEventListener("wheel", wakeAll);
    window.removeEventListener("pointerdown", wakeAll);
    window.removeEventListener("keydown", wakeOnKey, true);
  }
};
