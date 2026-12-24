import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";

import { openTails, runKey } from "@/lib/activity";
import type { Machine, Run } from "@/lib/machines";

const NOW = new Date(2026, 11, 2, 0, 10).getTime();

const run = (id: string, fields: Partial<Run> = {}) =>
  ({
    endedAt: null,
    id,
    startedAt: new Date(2026, 11, 2, 0, 5).toISOString(),
    status: "ok",
    tail: [],
    what: "update",
    ...fields,
  }) satisfies Run;

const QUIET = {
  apps: [],
  chosen: null,
  devbox: null,
  here: false,
  installed: null,
  kind: "vm",
  rex: null,
  spoke: "trusted",
  state: "online",
  t3: null,
  tailscale: null,
  tunnel: null,
  units: null,
  vitals: null,
} satisfies Omit<Machine, "name" | "runs">;

const machine = (name: string, runs: Run[]) =>
  ({
    ...QUIET,
    name,
    runs,
  }) satisfies Machine;

const applying = run("r2", {
  status: "running",
  tail: ["==> installing uv"],
  what: "apply",
});

const FLEET = [
  machine("edge-7", [applying]),
  machine("edge-9", [run("r1", { what: "tunnel" })]),
];

let root: Root | null = null;

const step = async (work: () => void) => {
  await act(async () => {
    work();
    await Promise.resolve();
  });
};

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ window }) =>
          await Promise.resolve(new window.Response("", { status: 404 })),
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { FleetActivity } = await import("@/components/activity");

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();

  for (const key of openTails.getOpen()) {
    openTails.setOpen(key, false);
  }
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const show = async () => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(
      <FleetActivity filter={{ status: "all" }} machines={FLEET} now={NOW} />
    );
  });
};

const search = async (text: string) => {
  await step(() => {
    const input = document.querySelector<HTMLInputElement>(
      'input[type="search"]'
    );

    if (input === null) {
      throw new Error("no search field");
    }

    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const machinesShown = () =>
  [...document.querySelectorAll('a[href^="#/machines/"]')].map(
    ({ textContent }) => textContent
  );

const textOf = () => document.body.textContent ?? "";

describe("the Activity page's search", () => {
  test("keeps the runs whose name or machine holds what is typed", async () => {
    await show();

    expect(machinesShown()).toEqual(["edge-7", "edge-9"]);

    await search("published");

    expect(machinesShown()).toEqual(["edge-9"]);

    await search("EDGE-7");

    expect(machinesShown()).toEqual(["edge-7"]);
  });

  test("says when no run matches, and clears the search to show every run again", async () => {
    await show();
    await search("backup");

    expect(machinesShown()).toEqual([]);
    expect(textOf()).toContain("No run’s name or machine holds “backup”.");

    const clear = [...document.querySelectorAll("button")].find(
      ({ textContent }) => textContent === "Clear the search"
    );

    await step(() => {
      clear?.click();
    });

    expect(machinesShown()).toEqual(["edge-7", "edge-9"]);
    expect(document.activeElement?.getAttribute("type")).toBe("search");
  });
});

describe("a run's row on the Activity page", () => {
  test("opens its log under it when pressed, and the log stays open for the machine's tab", async () => {
    await show();

    const button = document.querySelector<HTMLButtonElement>(
      "button[aria-expanded]"
    );

    expect(button?.textContent).toBe("Changed agents, apps, tools and skills");
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="log"]')).toBeNull();

    await step(() => {
      button?.click();
    });

    const log = document.querySelector(
      `[id="${button?.getAttribute("aria-controls") ?? ""}"]`
    );

    expect(button?.getAttribute("aria-expanded")).toBe("true");
    expect(log?.querySelector('[role="log"]')?.textContent).toContain(
      "==> installing uv"
    );
    expect(openTails.getOpen().has(runKey("edge-7", applying))).toBe(true);

    await step(() => {
      button?.click();
    });

    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="log"]')).toBeNull();
  });
});
