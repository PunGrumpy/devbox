import { afterAll, expect, jest, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ window }) => {
          await Promise.resolve();

          return new window.Response(
            JSON.stringify({ url: "https://github.example.com/login" }),
            {
              headers: { "content-type": "application/json" },
              status: 200,
            }
          );
        },
      },
    },
    navigation: { disableMainFrameNavigation: true },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { SignIn } = await import("@/components/login");

afterAll(async () => {
  jest.useRealTimers();
  await GlobalRegistrator.unregister();
});

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await settled();
  });
};

const button = () => document.querySelector("button");

test("a page that never left for GitHub lets the person sign in again", async () => {
  jest.useFakeTimers();

  const root = createRoot(document.body);

  await step(() => {
    root.render(
      <SignIn
        origin="https://hub.example.com"
        refused={null}
        way={{ signIn: "ready", user: null }}
      />
    );
  });
  await step(() => {
    button()?.click();
  });

  expect(button()?.textContent).toBe("Signing in…");
  expect(button()?.disabled).toBe(true);

  await step(() => {
    jest.advanceTimersByTime(40_000);
  });

  expect(button()?.textContent).toBe("Sign in with GitHub");
  expect(button()?.disabled).toBe(false);

  await step(() => {
    root.unmount();
  });
});
