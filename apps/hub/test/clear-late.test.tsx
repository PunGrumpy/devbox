import { afterEach, describe, expect, mock, test } from "bun:test";

import { clearCode } from "@/components/clear-code";
import { HUB_PARTS } from "@/components/hub-parts";
import { roomPart, storagePart } from "@/components/storage-part";
import type { Storage } from "@/lib/machines";
import { createPart } from "@/lib/part";

import { settledStep } from "./support/step";
import { storage, storing } from "./support/storage";

const late = {
  asked: 0,
  come: Promise.withResolvers<null>(),
};

const PARTS = "@/components/storage-part";

const partsAnew = async () => {
  late.asked = 0;
  late.come = Promise.withResolvers<null>();

  await mock.module(PARTS, () => ({
    roomPart,
    storagePart,
    clearPart: createPart(async () => {
      late.asked += 1;
      await late.come.promise;

      return clearCode(HUB_PARTS);
    }),
  }));
};

await partsAnew();

await roomPart.ask();

const { livePage } = await import("./support/live-page");
const { show } = livePage(1280);

afterEach(partsAnew);

const full = (name: string) =>
  storing(
    name,
    {},
    {
      vitals: {
        cpu: null,
        disk: { total: 100e9, used: 91e9 },
        load: 0,
        memory: { total: 16e9, used: 4e9 },
        network: null,
      },
    }
  );

const button = () =>
  [...document.querySelectorAll<HTMLButtonElement>("main button")].find(
    ({ textContent }) => textContent === "Clear space"
  );

const question = () => document.querySelector('[role="dialog"]')?.textContent;

const section = () =>
  [...document.querySelectorAll("main section")].find(
    (each) => each.querySelector("h2")?.textContent === "Storage"
  );

const press = async () => {
  await settledStep(() => {
    button()?.focus();
    button()?.click();
  });
};

const comes = async () => {
  await settledStep(() => {
    late.come.resolve(null);
  });
  await settledStep();
};

describe("what a press on Clear space needs", () => {
  test("is asked for as the pointer comes to its row, and not before", async () => {
    await show("#/look", [full("edge-1")], [], "signed-in", "owner");

    expect(late.asked).toBe(0);

    await settledStep(() => {
      button()?.closest("li")?.dispatchEvent(new Event("pointerenter"));
    });

    expect(late.asked).toBe(1);
  });

  test("is asked for as the button gets the focus", async () => {
    await show("#/look", [full("edge-2")], [], "signed-in", "owner");
    await settledStep(() => {
      button()?.focus();
    });

    expect(late.asked).toBe(1);
  });

  test("opens the question once it is here, for a press that came first, and leaves the focus where it is", async () => {
    await show("#/look", [full("edge-3")], [], "signed-in", "owner");

    const pressed = button();

    await press();

    expect(question()).toBeUndefined();
    expect(pressed?.getAttribute("aria-busy")).toBe("true");

    await comes();

    expect(question()).toContain("Clear 10 GB on edge-3?");
    expect(button()).toBe(pressed);
    expect(pressed?.getAttribute("aria-busy")).toBe("false");
  });

  test("says that it did not load, and comes at the next press", async () => {
    await show("#/look", [full("edge-4")], [], "signed-in", "owner");
    await press();
    await settledStep(() => {
      late.come.reject(new Error("the hub went away"));
    });

    expect(document.querySelector("main")?.textContent).toContain(
      "What clears space did not load. Try again."
    );

    late.come = Promise.withResolvers<null>();
    await press();
    await comes();

    expect(question()).toContain("Clear 10 GB on edge-4?");
  });

  test("comes by itself for a machine that clears, which has no button", async () => {
    await show(
      "#/look",
      [{ ...full("edge-5"), storage: storage({ state: "clearing" }) }],
      [],
      "signed-in",
      "owner"
    );

    expect(late.asked).toBe(1);
    expect(button()).toBeUndefined();
  });
});

describe("a machine’s own page", () => {
  test.each([
    ["with caches and worktrees", {}],
    ["with nothing to clear", { back: 0, goes: [] }],
    [
      "with something nobody can size",
      { back: 0, goes: [{ back: null, count: 2, kind: "worktrees" }] },
    ],
    [
      "with a kind this page does not know",
      { goes: [{ back: 10e9, count: 1, kind: "moon-dust" }] },
    ],
    ["that never said when it looked", { at: null }],
  ] satisfies [string, Partial<Storage>][])(
    "says the same of one %s before and after that code is here",
    async (what, held) => {
      const name = `node-${what.length}`;

      await show(
        `#/machines/${name}`,
        [storing(name, held)],
        [],
        "signed-in",
        "owner"
      );
      await settledStep();

      const before = section()?.textContent;

      expect(late.asked).toBe(0);
      expect(before).toContain("View storage");

      await settledStep(() => {
        section()?.dispatchEvent(new Event("pointerenter"));
      });
      await comes();

      expect(section()?.textContent).toBe(before ?? "");
    }
  );
});
