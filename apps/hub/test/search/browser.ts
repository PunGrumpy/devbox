import { jest } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

const START = Date.parse("2026-12-02T10:00:00Z");
const SECOND = 1000;
const SLICES = 12;
const SETTLES = 8;

/** One request of the page, as its address and what it sends. */
export interface Requested {
  readonly body: string;
  readonly method: string;
  readonly url: string;
}

/** What comes back: a status and a body, or nothing where the line broke. */
export type Answered = Promise<{
  readonly body: string;
  readonly status: number;
}>;

interface Line {
  answer: (requested: Requested) => Answered;
  moved: number;
}

const line: Line = {
  answer: async () => await Promise.reject(new TypeError("No page is open.")),
  moved: 0,
};

const load = async () => {
  if (!GlobalRegistrator.isRegistered) {
    GlobalRegistrator.register({
      height: 900,
      settings: {
        fetch: {
          interceptor: {
            beforeAsyncRequest: async ({ request, window: { Response } }) => {
              line.moved += 1;

              const { method, url } = request;
              const asked = await request.text();

              const { body, status } = await line.answer({
                body: asked,
                method,
                url,
              });

              line.moved += 1;

              return new Response(body, { status });
            },
          },
        },
      },
      url: "https://hub.example.com/",
      width: 1280,
    });
  }

  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

  const [{ act }, { createRoot }] = await Promise.all([
    import("react"),
    import("react-dom/client"),
  ]);

  return { act, createRoot };
};

interface Loading {
  done: ReturnType<typeof load> | null;
}

const loading: Loading = { done: null };

/** React and the page's window, once for every search that draws in one. */
export const inWindow = async () => {
  loading.done ??= load();

  return await loading.done;
};

interface Queue {
  last: Promise<unknown>;
}

const queue: Queue = { last: Promise.resolve() };

/** Runs `run` once whatever ran before it is over, since a window holds one page at a time. */
export const alone = async <Value>(run: () => Promise<Value>) => {
  const before = queue.last;
  const { promise, resolve } = Promise.withResolvers<null>();

  queue.last = promise;
  await before;

  try {
    return await run();
  } finally {
    resolve(null);
  }
};

const createHashTeller = () => {
  let { hash } = window.location;

  return () => {
    if (window.location.hash !== hash) {
      ({ hash } = window.location);
      window.dispatchEvent(new Event("hashchange"));
    }
  };
};

const settledTimes: (
  times: number,
  each?: () => void
) => Promise<void> = async (times, each) => {
  if (times > 0) {
    await settled();
    each?.();
    await settledTimes(times - 1, each);
  }
};

/** Waits for what was answered to reach whoever asked. */
export const untilSettled = async () => {
  await settledTimes(SETTLES);
};

const slicesOf = (ms: number) => {
  const seconds = Math.min(SLICES, Math.floor(ms / SECOND));

  return [
    ...Array.from({ length: seconds }, () => SECOND),
    ms - seconds * SECOND,
  ].filter((slice) => slice > 0);
};

interface Shown {
  root: Root | null;
}

/**
 * A page in a window whose requests go to `answer` and whose time moves only as told: a second at a
 * time at first, and then all that is left at once. `rest` waits for what the page does off its thread.
 */
export const openWindow = async (
  answer: Line["answer"],
  rest?: () => Promise<void>
) => {
  const { act, createRoot } = await inWindow();
  const tellHash = createHashTeller();
  const host = document.createElement("div");
  const shown: Shown = { root: null };

  line.answer = answer;
  jest.useFakeTimers({ now: START });
  document.body.append(host);

  const settle: (run?: () => void) => Promise<void> = async (run) => {
    const { moved } = line;

    await act(async () => {
      run?.();
      await settledTimes(SETTLES, tellHash);

      if (rest !== undefined) {
        await rest();
        await settledTimes(SETTLES, tellHash);
      }
    });

    if (line.moved !== moved) {
      await settle();
    }
  };

  const pass = async ([slice, ...later]: readonly number[]) => {
    if (slice !== undefined) {
      await settle(() => {
        jest.advanceTimersByTime(slice);
      });
      await pass(later);
    }
  };

  return {
    settle,
    advance: async (ms: number) => {
      await pass(slicesOf(ms));
    },
    close: async () => {
      await settle(() => {
        shown.root?.unmount();
      });
      document.body.replaceChildren();
    },
    leave: () => {
      jest.useRealTimers();
    },
    show: async (page: ReactNode) => {
      shown.root ??= createRoot(host);

      const { root } = shown;

      await settle(() => {
        root.render(page);
      });
    },
  };
};
