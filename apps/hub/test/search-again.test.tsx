import { expect, test } from "bun:test";

import { livePage } from "./support/live-page";
import { step } from "./support/step";

const { show } = livePage(1280);

const panelOf = () => {
  const panel = document.querySelector<HTMLDialogElement>(
    'dialog[aria-label="Search the hub"]'
  );

  if (panel === null) {
    throw new Error("The page has no search.");
  }

  return panel;
};

const animationOf = ({ promise, reject }: PromiseWithResolvers<null>) => ({
  cancel: () => {
    reject(new DOMException("The user aborted a request.", "AbortError"));
  },
  finished: promise,
});

const animated = (panel: HTMLDialogElement) => {
  let playing: PromiseWithResolvers<null>[] = [];

  Object.assign(panel, {
    animate: () => {
      const each = Promise.withResolvers<null>();
      each.promise.catch(() => null);
      playing.push(each);

      return animationOf(each);
    },
    getAnimations: () => {
      const now = playing.map(animationOf);
      playing = [];

      return now;
    },
  });

  return () => {
    for (const { resolve } of playing) {
      resolve(null);
    }
  };
};

const pressSearch = async () => {
  await step(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        key: "k",
      })
    );
  });
};

const clickBeside = async (panel: HTMLDialogElement) => {
  await step(() => {
    panel.click();
  });
};

const TRIGGER = { height: 32, left: 200, top: 60, width: 32 };

const clickOnTrigger = async (over: Element | null) => {
  await step(() => {
    over?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 210, clientY: 70 })
    );
  });
};

test("a click on the search button while search closes over it keeps it open, and one while it is open closes it", async () => {
  await show("#/machines");
  const panel = panelOf();
  const end = animated(panel);

  const trigger = document.querySelector<HTMLElement>(
    'aside button[aria-label="Search"]'
  );

  Object.assign(trigger ?? {}, { getBoundingClientRect: () => TRIGGER });

  await pressSearch();
  await clickBeside(panel);
  await clickOnTrigger(panel.querySelector("input"));
  await step(end);

  expect(panel.open).toBe(true);
  expect(document.activeElement).toBe(panel.querySelector("input"));

  await clickBeside(panel);
  await clickOnTrigger(panel);
  await step(end);

  expect(panel.open).toBe(true);

  await clickOnTrigger(panel);
  await step(end);

  expect(panel.open).toBe(false);
});

test("search asked for again while it closes stays open", async () => {
  await show("#/machines");
  const panel = panelOf();
  const end = animated(panel);

  await pressSearch();
  await clickBeside(panel);
  expect(panel.open).toBe(true);

  await pressSearch();
  await step(end);

  expect(panel.open).toBe(true);
  expect(document.activeElement).toBe(panel.querySelector("input"));

  await clickBeside(panel);
  await step(end);

  expect(panel.open).toBe(false);
});
