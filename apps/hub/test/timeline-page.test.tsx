import { afterAll, afterEach, describe, expect, jest, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";

import { openTails, runKey } from "@/lib/activity";
import type { Machine, Run } from "@/lib/machines";
import type { Change } from "@/lib/record";
import type { RecordState } from "@/lib/record-store";
import type { ActivityShow } from "@/lib/timeline";

import { machine } from "./support/machine";
import { project } from "./support/projects";
import { change } from "./support/record";
import { step } from "./support/step";
import { typeIn } from "./support/type-in";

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
  width: 390,
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Activity } = await import("@/components/activity");
const { ActivityList } = await import("@/components/timeline");

const NOW = Date.parse("2026-12-02T10:00:00.000Z");

const STATE: RecordState = {
  next: null,
  older: { kind: "idle" },
  rows: [change(1)],
  why: null,
};

let root: Root | null = null;
let asked: string[] = [];

interface Around {
  machines?: readonly Machine[];
  tab?: ActivityShow;
}

const show = async (
  over: Partial<RecordState>,
  { machines = [machine("edge-7")], tab = "all" }: Around = {}
) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  const shown = root;

  await step(() => {
    shown.render(
      <ActivityList
        machines={machines}
        now={NOW}
        onOlder={() => {
          asked.push("older");
        }}
        onRetry={() => {
          asked.push("again");
        }}
        projects={[project("shop")]}
        record={{ ...STATE, ...over }}
        show={tab}
      />
    );
  });
};

const PARTS = [".line-name", ".line-words"];

const cellsShown = () =>
  [...document.querySelectorAll("[data-line]")].map((line) =>
    PARTS.map((part) => line.querySelector(part)?.textContent)
  );

const rowsOf = async (...rows: readonly Change[]) => {
  await show({ rows });

  return cellsShown();
};

const run = (id: string, over: Partial<Run> = {}) =>
  ({
    id,
    endedAt: "2026-12-02T09:01:49.000Z",
    startedAt: "2026-12-02T09:00:01.000Z",
    status: "ok",
    tail: ["==> installing uv"],
    what: "update",
    ...over,
  }) satisfies Run;

const search = async (text: string) => {
  await step(() => {
    typeIn(document.querySelector("input"), text);
  });
};

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  asked = [];
  document.body.replaceChildren();

  for (const key of openTails.getOpen()) {
    openTails.setOpen(key, false);
  }
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const press = async (key: string) => {
  await step(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key })
    );
  });

  return document.activeElement?.getAttribute("href");
};

describe("the Activity page", () => {
  test("says who asked for what, where, and how it ended", async () => {
    expect(
      await rowsOf(
        change(3, { about: { project: "shop" }, action: "deploy" }),
        change(2, {
          about: { person: "example-dev", role: "viewer" },
          action: "add-person",
          by: { kind: "agent" },
          machine: null,
          outcome: "refused",
        }),
        change(1, { action: "reboot", machine: "gone-1", outcome: "failed" })
      )
    ).toEqual([
      ["Deploy shop", "Donemade-up-user on edge-7"],
      ["Let example-dev in as a viewer", "RefusedAn agent on the hub"],
      ["Reboot", "Failedmade-up-user on gone-1"],
    ]);
    expect(
      [...document.querySelectorAll("[data-line] a")].map((link) =>
        link.getAttribute("href")
      )
    ).toEqual([
      "#/projects/edge-7/shop/releases",
      "#/machines/edge-7",
      "#/settings/people",
    ]);
  });

  test("goes by key past a row that leads nowhere", async () => {
    await rowsOf(
      change(3, { about: { project: "shop" }, action: "deploy" }),
      change(2, { action: "reboot", machine: "gone-1" }),
      change(1, { action: "add-person", machine: null })
    );

    expect(await press("j")).toBe("#/projects/edge-7/shop/releases");
    expect(await press("j")).toBe("#/settings/people");
    expect(await press("k")).toBe("#/projects/edge-7/shop/releases");
  });

  test("says that a machine may have done what no clear answer came to, and marks it as no failure", async () => {
    await rowsOf(change(1, { outcome: "unknown" }));

    expect(document.body.textContent).toContain(
      "Not known means that no clear answer came to the hub, so the machine may have done it."
    );
    expect(document.querySelector("[data-line] .bg-destructive")).toBeNull();

    await rowsOf(change(1, { outcome: "failed" }));

    expect(document.body.textContent).not.toContain("Not known");
    expect(
      document.querySelector("[data-line] .bg-destructive")
    ).not.toBeNull();
  });

  test("says how many rows show, not how many changes it read", async () => {
    await show({ rows: [change(2, { machine: "edge-8" }), change(1)] });

    expect(document.querySelector("output")?.textContent).toBe(
      "2 changes shown"
    );

    await search("edge-8");

    expect(document.querySelector("output")?.textContent).toBe(
      "1 change shown"
    );
  });

  test("offers older rows while the hub has them, and says that the search leaves them out", async () => {
    await show({ next: 1 });

    expect(document.body.textContent).not.toContain("This looks through");

    await search("nothing like it");

    expect(document.querySelector("[data-line]")).toBeNull();
    expect(document.body.textContent).toContain(
      "This looks through the 1 change read so far."
    );

    await step(() => {
      button("Show older")?.click();
    });

    expect(asked).toEqual(["older"]);
  });

  test("moves the focus to the end of the list when the last older rows come", async () => {
    await show({ next: 1 });
    await step(() => {
      button("Show older")?.focus();
      button("Show older")?.click();
    });
    await show({ next: null, rows: [change(2), change(1)] });

    expect(button("Show older")).toBeUndefined();
    expect(document.activeElement?.textContent).toStartWith("Kept for 90 days");
  });

  test("says why older rows did not come, and still offers them", async () => {
    await show({
      next: 1,
      older: { kind: "failed", why: "The hub could not read its record." },
    });

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      "The hub could not read its record."
    );
    expect(button("Show older")).toBeDefined();
  });

  test("before the first answer shows the table's shape, and says why when none comes", async () => {
    await show({ rows: null });

    expect(document.querySelector('[aria-busy="true"] [inert]')).not.toBeNull();

    await show({ rows: null, why: "The hub could not read its record." });

    expect(document.body.textContent).toBe(
      "The hub could not read its record.Try again"
    );

    await step(() => {
      button("Try again")?.click();
    });

    expect(asked).toEqual(["again"]);
  });

  test("keeps the rows it has when the hub stops saying the newest", async () => {
    await show({ why: "The hub is not answering." });

    expect(document.body.textContent).toContain(
      "The hub is not answering. This is what it said last."
    );
    expect(document.querySelectorAll("[data-line]")).toHaveLength(1);
  });

  test("says what would be here when nobody asked for anything", async () => {
    await show({ rows: [] });

    expect(document.body.textContent).toStartWith("Nothing yet.");
    expect(document.querySelector("input")).toBeNull();
  });

  test("still shows the runs its machines report when a hub keeps no record, and says why", async () => {
    await show(
      { rows: null, why: "This hub keeps no record." },
      { machines: [machine("edge-7", { runs: [run("a")] })] }
    );

    expect(document.body.textContent).toContain("This hub keeps no record.");
    expect(cellsShown()).toEqual([["Update devbox", "Done1m 48sOn edge-7"]]);
  });
});

describe("a change that started a run", () => {
  const applying = run("a", { status: "failed", tail: ["error: disk full"] });
  const fleet = [machine("edge-7", { runs: [applying] })];

  test("is one row with who asked, how the run ended and why it failed", async () => {
    await show(
      { rows: [change(1, { outcome: "started" })] },
      { machines: fleet }
    );

    expect(cellsShown()).toEqual([
      ["Update devboxerror: disk full", "Failed1m 48smade-up-user on edge-7"],
    ]);
    expect(
      document
        .querySelector('[data-line] a[href^="#/machines"]')
        ?.getAttribute("href")
    ).toBe("#/machines/edge-7/activity");
  });

  test("opens its log under the row, and the log stays open on the machine's own tab", async () => {
    await show({ rows: [change(1)] }, { machines: fleet });

    const opener = document.querySelector<HTMLButtonElement>(
      "button[aria-expanded]"
    );

    expect(opener?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="log"]')).toBeNull();

    await step(() => {
      opener?.click();
    });

    const log = document.querySelector(
      `[id="${opener?.getAttribute("aria-controls") ?? ""}"]`
    );

    expect(log?.querySelector('[role="log"]')?.textContent).toContain(
      "error: disk full"
    );
    expect(openTails.getOpen().has(runKey("edge-7", applying))).toBe(true);

    await step(() => {
      root?.render(<Activity name="edge-7" now={NOW} runs={[applying]} />);
    });

    expect(document.querySelector('[aria-expanded="true"]')).not.toBeNull();
  });
});

describe("the tabs of the Activity page", () => {
  const fleet = [
    machine("edge-7", { runs: [run("a")] }),
    machine("edge-3", { runs: null, spoke: null, state: "offline" }),
  ];

  const rows = [change(2, { action: "reboot" }), change(1)];

  test("each have their own address, and mark the one that shows", async () => {
    await show({ rows }, { machines: fleet, tab: "setup" });

    expect(
      [...document.querySelectorAll('nav a[href^="#/activity"]')].map((tab) => [
        tab.textContent,
        tab.getAttribute("href"),
        tab.getAttribute("aria-current"),
      ])
    ).toEqual([
      ["All", "#/activity", null],
      ["Setup runs", "#/activity?show=setup", "true"],
      ["Failed", "#/activity?show=failed", null],
    ]);
  });

  test("Setup runs leaves out the rest, and names the machines that report none", async () => {
    await show({ rows }, { machines: fleet });

    expect(cellsShown()).toHaveLength(2);
    expect(document.querySelector("details")).toBeNull();

    await show({ rows }, { machines: fleet, tab: "setup" });

    expect(cellsShown().map(([what]) => what)).toEqual(["Update devbox"]);
    expect(document.querySelector("summary")?.textContent).toBe(
      "No runs from edge-3"
    );
    expect(document.querySelector("details")?.open).toBe(false);
  });

  test("Failed says when nothing did, and leads back to everything", async () => {
    await show({ rows }, { machines: fleet, tab: "failed" });

    expect(document.querySelector("[data-line]")).toBeNull();
    expect(document.body.textContent).toContain("Nothing failed.");
    expect(
      [...document.querySelectorAll("a")]
        .find(({ textContent }) => textContent === "Show all activity")
        ?.getAttribute("href")
    ).toBe("#/activity");
  });

  test("clearing a search that finds nothing shows the rows again, with the focus in the field", async () => {
    await show({ rows }, { machines: fleet });
    await search("backup");

    expect(document.body.textContent).toContain("“backup”");

    await step(() => {
      button("Clear the search")?.click();
    });

    expect(cellsShown()).toHaveLength(2);
    expect(document.activeElement?.getAttribute("type")).toBe("search");
  });

  test("typing a search does not match changes to runs again, and a new list does", async () => {
    let reads = 0;
    const counted = machine("edge-7");

    Object.defineProperty(counted, "runs", {
      get: () => {
        reads += 1;

        return [run("run-1")];
      },
    });

    const machines = [counted];

    await show({ rows }, { machines });
    const first = reads;

    await search("upd");
    await search("update");

    expect(first).toBeGreaterThan(0);
    expect(reads).toBe(first);

    await show({ rows: [...rows, change(rows.length + 1)] }, { machines });

    expect(reads).toBeGreaterThan(first);
  });
});

describe("a long day of runs", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("shows a log left open far down from the first draw, so no gap is short of its height", async () => {
    jest.useFakeTimers();

    const runs = Array.from({ length: 60 }, (_, index) =>
      run(`run-${index}`, {
        endedAt: null,
        startedAt: new Date(NOW - (index + 1) * 60_000).toISOString(),
      })
    );

    openTails.setOpen(runKey("edge-7", run("run-40")), true);
    await show({ rows: [] }, { machines: [machine("edge-7", { runs })] });

    const gaps = [...document.querySelectorAll<HTMLElement>("[data-gap]")];
    const opened = document.querySelectorAll('[aria-expanded="true"]');

    expect(opened).toHaveLength(1);
    expect(gaps).toHaveLength(2);
    expect(gaps[1]?.dataset.gap).toBe("19");
  });
});
