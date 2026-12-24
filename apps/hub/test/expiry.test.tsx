import { afterAll, afterEach, expect, jest, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { machine } from "./support/live-page";

const MINUTE = 60_000;

let answer = { body: "", status: 503 };

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ window }) => {
          await Promise.resolve();

          return new window.Response(answer.body, {
            headers: { "content-type": "application/json" },
            status: answer.status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { AddMachineSheet } = await import("@/components/add-machine");

const { ActionButton, ActionResult, useMachineAction } =
  await import("@/components/actions");

let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await settled();
  });
};

const mount = async (page: ReactNode) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(page);
  });
};

const press = async (name: string) => {
  await step(() => {
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent === name)
      ?.click();
  });
};

const pageText = () => document.body.textContent ?? "";

const sleepFor = async (ms: number) => {
  jest.setSystemTime(Date.now() + ms);

  await step(() => {
    jest.advanceTimersByTime(1000);
  });
};

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
  jest.useRealTimers();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const WAITING = machine("edge-7", {
  spoke: null,
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  },
});

const Pair = () => {
  const control = useMachineAction("edge-7");
  const { state } = control;

  return (
    <>
      <ActionButton action="pair" control={control} />
      {state === null || state.phase === "confirming" ? null : (
        <ActionResult
          name="edge-7"
          onDismiss={control.handleCancel}
          state={state}
        />
      )}
    </>
  );
};

test("a command whose code ran out while the computer slept says it expired", async () => {
  jest.useFakeTimers();
  answer = {
    body: JSON.stringify({
      code: "made-up-code",
      expiresAt: new Date(Date.now() + 10 * MINUTE).toISOString(),
      name: "edge-7",
    }),
    status: 201,
  };

  await mount(
    <AddMachineSheet enroll hubKey="-pub-key-123" machines={[WAITING]} />
  );
  await press("Make a command");

  expect(pageText()).toContain("made-up-code");

  await sleepFor(9 * MINUTE);

  expect(pageText()).toContain("made-up-code");

  await sleepFor(2 * MINUTE);

  expect(pageText()).not.toContain("made-up-code");
  expect(pageText()).toContain("This command expired.");
});

test("a pairing link that ran out while the computer slept goes away", async () => {
  jest.useFakeTimers();
  answer = {
    body: JSON.stringify({ url: "https://edge-7.example.com/pair" }),
    status: 200,
  };

  await mount(<Pair />);
  await press("Pair this device");

  expect(pageText()).toContain("Pairing link, good for 15 minutes.");

  await sleepFor(14 * MINUTE);

  expect(pageText()).toContain("Pairing link, good for 15 minutes.");

  await sleepFor(2 * MINUTE);

  expect(pageText()).not.toContain("Pairing link");
});
