import { afterAll, afterEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { useRef } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Machine, Run } from "@/lib/machines";

import { machine } from "./support/live-page";
import { settledStep } from "./support/step";

const asked: string[] = [];
const replies: ((body: string) => void)[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { promise, resolve } = Promise.withResolvers<string>();

          asked.push(new URL(request.url).pathname);
          replies.push(resolve);

          return new window.Response(await promise, {
            headers: { "content-type": "application/json" },
            status: 202,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { useFocusBack } = await import("@/components/actions");
const { AddMachineSheet } = await import("@/components/add-machine");
const { NoSuchMachine, Refresh } = await import("@/components/pages");
const { SetupSection, useApply } = await import("@/components/setup");

let root: Root | null = null;

const show = async (page: ReactNode) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  await settledStep(() => {
    root?.render(page);
  });
};

afterEach(async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  asked.length = 0;
  replies.length = 0;
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const press = async (name: string) => {
  await settledStep(() => {
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent?.startsWith(name))
      ?.click();
  });
};

const type = async (placeholder: string, text: string) => {
  const field = document.querySelector(`input[placeholder="${placeholder}"]`);

  await settledStep(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(field, text);
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const submitButton = () => {
  const button = document.querySelector<HTMLButtonElement>(
    'button[type="submit"]'
  );

  if (button === null) {
    throw new Error("no button that submits");
  }

  return button;
};

const submit = async () => {
  await settledStep(() => {
    submitButton().focus();
    submitButton().click();
  });
};

const heldBy = (button: HTMLButtonElement) =>
  document.activeElement === button && !button.disabled;

test("Make a command asks for one code however often it is pressed, and keeps the keyboard", async () => {
  await show(<AddMachineSheet enroll hubKey="pub-key-123" machines={[]} />);
  await type("edge-7", "edge-7");

  const button = submitButton();

  await submit();
  await submit();

  expect(asked).toEqual(["/api/enroll"]);
  expect(button.textContent).toBe("Making…");
  expect(heldBy(button)).toBe(true);
});

test("Install starts one install however often it is pressed, and keeps the keyboard when the hub refuses", async () => {
  await show(
    <AddMachineSheet
      enroll
      hubKey="pub-key-123"
      machines={[machine("edge-1", { here: true })]}
    />
  );
  await press("Over SSH");
  await type("edge-7", "edge-7");
  await type("pun", "pun");
  await type("edge-7.example.com", "edge-7.example.com");

  const button = submitButton();

  await submit();
  await submit();

  expect(asked).toHaveLength(1);
  expect(button.textContent).toBe("Starting…");
  expect(heldBy(button)).toBe(true);

  await settledStep(() => {
    replies[0]?.("not json");
  });

  expect(button.textContent).toBe("Install");
  expect(heldBy(button)).toBe(true);
});

const HAS = { agents: [], apps: [], skills: [], tools: [] };
const WANTS = { ...HAS, apps: ["herdr"] } satisfies Machine["chosen"];

const applyRun = (status: string) =>
  ({
    endedAt: status === "running" ? null : "2026-12-02T10:21:00Z",
    id: "20261202T102000000Z-new000",
    startedAt: "2026-12-02T10:20:00.000Z",
    tail: [],
    what: "apply",
    status,
  }) satisfies Run;

const applies = () => asked.filter((path) => path.endsWith("/apply"));

const Workspace = ({ on }: { on: Machine }) => (
  <SetupSection
    fleet={[]}
    hubKey="pub-key-123"
    machine={on}
    setup={useApply(on)}
  />
);

test("Apply sends one change however often it is pressed, and keeps the keyboard until its run has ended", async () => {
  await show(<Workspace on={machine("edge-7", { chosen: HAS, runs: [] })} />);
  await press("herdr");

  const button = submitButton();

  await submit();
  await submit();

  expect(applies()).toEqual(["/api/machines/edge-7/apply"]);
  expect(heldBy(button)).toBe(true);

  await settledStep(() => {
    replies[0]?.(JSON.stringify({ run: applyRun("running").id }));
  });
  await submit();

  expect(document.body.textContent).toContain("edge-7 is setting itself up.");
  expect(applies()).toHaveLength(1);
  expect(heldBy(button)).toBe(true);

  await show(
    <Workspace
      on={machine("edge-7", { chosen: WANTS, runs: [applyRun("ok")] })}
    />
  );
  await submit();

  expect(document.body.textContent).not.toContain("setting itself up");
  expect(applies()).toHaveLength(1);
  expect(heldBy(button)).toBe(true);
});

test("Try again leaves the keyboard on the page when the answer takes it away", async () => {
  const again = (
    <Refresh
      label="Try again"
      onRefresh={async () => {
        await Promise.resolve();
      }}
    />
  );

  await show(
    <main id="content" tabIndex={-1}>
      {again}
    </main>
  );
  await settledStep(() => {
    document.querySelector("button")?.focus();
  });
  await show(<main id="content" tabIndex={-1} />);

  expect(document.activeElement?.id).toBe("content");
});

test("a page whose machine left leaves the keyboard on what stands in its place", async () => {
  await show(
    <main id="content" tabIndex={-1}>
      <button type="button">Workspace</button>
    </main>
  );
  await settledStep(() => {
    document.querySelector("button")?.focus();
  });
  await show(
    <main id="content" tabIndex={-1}>
      <NoSuchMachine name="edge-7" />
    </main>
  );

  expect(document.activeElement?.id).toBe("content");
});

const Asked = ({ busy, isOff }: { busy: boolean; isOff: boolean }) => {
  const button = useRef<HTMLButtonElement>(null);

  useFocusBack(button, busy);

  return (
    <main id="content" tabIndex={-1}>
      <button disabled={busy || isOff} ref={button} type="button">
        Restore
      </button>
    </main>
  );
};

test("a button its answer leaves disabled gives the keyboard to the page", async () => {
  await show(<Asked busy isOff={false} />);
  await show(<Asked busy={false} isOff />);

  expect(document.activeElement?.id).toBe("content");
});
