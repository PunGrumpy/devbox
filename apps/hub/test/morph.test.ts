import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { fold } from "@/lib/morph";

beforeAll(() => {
  GlobalRegistrator.register();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

/** A panel whose animations end when `end` is called, or are cancelled as a browser cancels them. */
const panelOf = () => {
  const panel = document.createElement("dialog");
  let playing: PromiseWithResolvers<null>[] = [];

  const animations = () =>
    playing.map(({ promise, reject }) => ({
      cancel: () => {
        reject(new DOMException("The user aborted a request.", "AbortError"));
      },
      finished: promise,
    }));

  Object.assign(panel, {
    animate: () => {
      const each = Promise.withResolvers<null>();
      each.promise.catch(() => null);
      playing.push(each);

      return animations().at(-1);
    },
    getAnimations: () => {
      const now = animations();
      playing = [];

      return now;
    },
  });

  return {
    end: () => {
      for (const { resolve } of playing) {
        resolve(null);
      }
    },
    panel,
  };
};

test("a second fold takes over from the first, which says it did not get there", async () => {
  const { end, panel } = panelOf();
  const field = document.createElement("button");
  const first = fold(panel, field);
  const second = fold(panel, field);

  end();

  expect(await Promise.all([first, second])).toEqual([false, true]);
});
