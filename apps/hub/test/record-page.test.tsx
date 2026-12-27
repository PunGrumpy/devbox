import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";

import type { Change } from "@/lib/record";
import type { RecordState } from "@/lib/record-store";

import { machine } from "./support/live-page";
import { project } from "./support/projects";
import { change } from "./support/record";
import { step } from "./support/step";

GlobalRegistrator.register({ url: "https://hub.example.com/", width: 390 });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { RecordList } = await import("@/components/record");

const NOW = Date.parse("2026-12-02T10:00:00.000Z");

const STATE: RecordState = {
  next: null,
  older: { kind: "idle" },
  rows: [change(1)],
  why: null,
};

let root: Root | null = null;
let asked: string[] = [];

const show = async (over: Partial<RecordState>) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  const shown = root;

  await step(() => {
    shown.render(
      <RecordList
        machines={[machine("edge-7")]}
        now={NOW}
        onOlder={() => {
          asked.push("older");
        }}
        onRetry={() => {
          asked.push("again");
        }}
        projects={[project("shop")]}
        record={{ ...STATE, ...over }}
      />
    );
  });
};

const rowsOf = async (...rows: readonly Change[]) => {
  await show({ rows });

  return [...document.querySelectorAll("tbody tr")].flatMap((row) => {
    const cells = [...row.querySelectorAll("td")];

    return cells.length === 0
      ? []
      : [cells.slice(1).map((cell) => cell.textContent)];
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
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("the Record page", () => {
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
      ["made-up-user", "Deploy shop", "edge-7", "Done"],
      ["An agent", "Let example-dev in as a viewer", "The hub", "Refused"],
      ["made-up-user", "Reboot", "gone-1", "Failed"],
    ]);
    expect(
      [...document.querySelectorAll("tbody a")].map((link) =>
        link.getAttribute("href")
      )
    ).toEqual([
      "#/projects/edge-7/shop/releases",
      "#/machines/edge-7",
      "#/settings/people",
    ]);
  });

  test("says that a machine may have done what no clear answer came to, and marks it as no failure", async () => {
    await rowsOf(change(1, { outcome: "unknown" }));

    expect(document.body.textContent).toContain(
      "Not known means that no clear answer came to the hub, so the machine may have done it."
    );
    expect(document.querySelector("tbody .bg-destructive")).toBeNull();

    await rowsOf(change(1, { outcome: "failed" }));

    expect(document.body.textContent).not.toContain("Not known");
    expect(document.querySelector("tbody .bg-destructive")).not.toBeNull();
  });

  test("offers older rows while the hub has them, and says that the search leaves them out", async () => {
    await show({ next: 1 });

    expect(document.body.textContent).not.toContain("The search looks");

    const field = document.querySelector("input");

    await step(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(field, "nothing like it");
      field?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(document.querySelector("table")).toBeNull();
    expect(document.body.textContent).toContain(
      "The search looks through the 1 newest."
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
    expect(document.activeElement?.textContent).toStartWith(
      "The hub keeps the last 90 days"
    );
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

    expect(document.querySelector('[aria-busy="true"][inert]')).not.toBeNull();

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
    expect(document.querySelectorAll("tbody td")).toHaveLength(5);
  });

  test("says what would be here when nobody asked for anything", async () => {
    await show({ rows: [] });

    expect(document.body.textContent).toStartWith("No changes yet.");
    expect(document.querySelector("input")).toBeNull();
  });
});
