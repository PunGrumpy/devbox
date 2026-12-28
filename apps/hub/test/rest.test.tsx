import { afterEach, describe, expect, jest, test } from "bun:test";

import { restWhile } from "@/lib/rest";

import { livePage, machine } from "./support/live-page";
import { settledStep, step } from "./support/step";

const { show } = livePage(1280, 900);

const ROW = 52;
const COUNT = 60;
const WIDEST = "node-57";

const names = Array.from(
  { length: COUNT },
  (_, index) => `node-${String(index).padStart(2, "0")}`
);

const rows = () => [
  ...document.querySelectorAll<HTMLTableRowElement>(
    "main tbody:not([inert]) tr:not([data-gap])"
  ),
];

const nameOf = (row: HTMLTableRowElement | undefined) =>
  row?.querySelector("a[data-row]")?.textContent;

const restingRows = () =>
  rows().filter(({ dataset }) => dataset.rest !== undefined);

const heightOf = (row: HTMLTableRowElement) => {
  if (row.dataset.rest === undefined) {
    return ROW;
  }

  return row.dataset.rest === "space"
    ? Number(row.style.height.replace("px", ""))
    : 0;
};

const tall = () => {
  let height = 0;

  for (const row of rows()) {
    height += heightOf(row);
  }

  return height;
};

const gapHeight = () => {
  const [gap] = document.querySelectorAll<HTMLElement>("main [data-gap]");

  return Number(gap?.dataset.gap ?? 0) * ROW;
};

const sliding = (scrolled = 0, slides = true) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();

  const boxOf = (element: Element) => {
    if (element.matches("[data-gap]")) {
      const top = (rows().length - scrolled) * ROW;
      const height = gapHeight();

      return { bottom: top + height, width: 900, height, top };
    }

    if (element instanceof HTMLTableRowElement) {
      const top = (rows().indexOf(element) - scrolled) * ROW;

      return { bottom: top + ROW, height: ROW, width: 900, top };
    }

    const width = element.textContent.includes(WIDEST) ? 200 : 90;

    return { bottom: 20, height: 20, top: 0, width };
  };

  return {
    browser: {
      boxOf,
      slides: () => slides,
      stopped: async () => {
        await promise;
      },
    },
    stop: () => {
      resolve(undefined);
    },
  };
};

type Sliding = ReturnType<typeof sliding>;

const folds: { done: Promise<void>; stop: () => void }[] = [];

const fold = ({ browser, stop }: Sliding) => {
  let moved = 0;

  const done = restWhile(() => {
    moved += 1;
  }, browser);

  folds.push({ done, stop });

  return moved;
};

afterEach(async () => {
  for (const { stop } of folds) {
    stop();
  }

  await Promise.all(
    folds.splice(0).map(async ({ done }) => {
      await done;
    })
  );
});

const press = async (key: string) => {
  await step(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

const frames = async (count: number): Promise<void> => {
  if (count > 0) {
    const { promise, resolve } = Promise.withResolvers<number>();
    requestAnimationFrame(resolve);
    await promise;
    await frames(count - 1);
  }
};

const open = async () => {
  await show(
    "#/machines",
    names.map((name) => machine(name))
  );
};

const filled = async (): Promise<void> => {
  if (rows().length < COUNT) {
    await settledStep();
    await filled();
  }
};

const showMany = async () => {
  await open();
  await filled();
};

describe("while the sidebar slides, the machine table", () => {
  test("leaves out the rows off the screen and stays as tall", async () => {
    await showMany();

    expect(fold(sliding(20))).toBe(1);

    const shown = rows()
      .filter(({ dataset }) => dataset.rest === undefined)
      .map(nameOf);

    expect(shown[0]).toBe("node-19");
    expect(shown.length).toBeLessThan(COUNT / 2);
    expect(tall()).toBe(COUNT * ROW);
  });

  test("keeps the row with a column's widest cell in the table, so no column changes its width", async () => {
    await showMany();
    fold(sliding());

    expect(
      nameOf(rows().find(({ dataset }) => dataset.rest === "widest"))
    ).toBe(WIDEST);
  });

  test("gets its rows back a few at a time once the sidebar stops", async () => {
    await showMany();

    const slide = sliding();
    fold(slide);

    const before = restingRows().length;

    slide.stop();
    await frames(3);

    const during = restingRows().length;

    expect(during).toBeGreaterThan(0);
    expect(during).toBeLessThan(before);
    expect(tall()).toBe(COUNT * ROW);

    await frames(COUNT);

    expect(restingRows()).toEqual([]);
    expect(rows().every(({ style }) => style.height === "")).toBe(true);
  });

  test("gets every row back at once when a key could move to one", async () => {
    await showMany();
    fold(sliding());
    await press("j");

    expect(restingRows()).toEqual([]);
  });

  test("gets every row back at once when the wheel turns", async () => {
    await showMany();
    fold(sliding());
    window.dispatchEvent(new Event("wheel"));

    expect(restingRows()).toEqual([]);
  });

  test("keeps the same rows out when the sidebar turns back halfway", async () => {
    await showMany();
    fold(sliding());

    const first = restingRows().map(nameOf);

    fold(sliding());

    expect(restingRows().map(nameOf)).toEqual(first);
    expect(tall()).toBe(COUNT * ROW);
  });

  test("keeps every row where the sidebar does not slide", async () => {
    await showMany();

    expect(fold(sliding(0, false))).toBe(1);
    expect(restingRows()).toEqual([]);
  });
});

const passFrames = async (count: number): Promise<void> => {
  if (count > 0) {
    await step(() => {
      jest.advanceTimersByTime(20);
    });
    await passFrames(count - 1);
  }
};

const FOLDS = [
  { name: "folds", times: 1 },
  { name: "folds and turns back halfway", times: 2 },
];

describe("while a list still fills", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test.each(FOLDS)(
    "a sidebar that $name leaves the list as tall as it will be, and every row comes in order",
    async ({ times }) => {
      jest.useFakeTimers();
      await open();

      const drawn = rows().map(nameOf);

      expect(drawn).toEqual(names.slice(0, 20));
      expect(tall() + gapHeight()).toBe(COUNT * ROW);

      const slides = Array.from({ length: times }, () => sliding());

      for (const slide of slides) {
        fold(slide);
      }

      expect(restingRows().length).toBeGreaterThan(0);
      expect(document.querySelector("[data-gap][data-rest]")).toBeNull();
      expect(rows().map(nameOf)).toEqual(drawn);
      expect(tall() + gapHeight()).toBe(COUNT * ROW);

      for (const slide of slides) {
        slide.stop();
      }

      await passFrames(COUNT);

      expect(rows().map(nameOf)).toEqual(names);
      expect(restingRows()).toEqual([]);
      expect(tall() + gapHeight()).toBe(COUNT * ROW);
    }
  );
});

test("a fold renders none of the page beside the sidebar again", async () => {
  let reads = 0;

  const counted = Object.defineProperty(machine("edge-7"), "vitals", {
    enumerable: true,
    get: () => {
      reads += 1;

      return null;
    },
  });

  await show("#/machines", [counted]);

  const shell = document.querySelector<HTMLElement>(".shell");
  const side = shell?.dataset.side;
  const before = reads;

  await press("[");

  expect(before).toBeGreaterThan(0);
  expect(reads).toBe(before);
  expect(shell?.dataset.side).not.toBe(side);
});
