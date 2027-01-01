import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";

import { thing, waitOf } from "../../../packages/cli/test/support/setups";
import type { SetupWait } from "../../../packages/machine/src/setup";
import { agree, question } from "./support/buttons";
import { setupsPage } from "./support/setups-page";
import { fresh, half, offline, THINGS, whole } from "./support/setups-pair";
import { settledStep } from "./support/step";

const page = setupsPage();

const GO = thing("tool", "go");
const CODEX = thing("agent", "codex");

const dialog = () => document.querySelector("dialog[open]");

const rows = () =>
  [...(dialog()?.querySelectorAll("li") ?? [])].map(
    ({ textContent }) => textContent
  );

const item = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    ({ textContent }) => textContent === label
  );

const choose = async (label: string) => {
  await settledStep(() => {
    item(label)?.click();
  });
  await settledStep();
};

const openWaiting = async (
  has: readonly Machine[],
  waits: readonly SetupWait[],
  over: Partial<Parameters<typeof page.open>[1]> = {}
) => {
  page.has(has);

  const id = await page.make({
    keeps: [],
    machines: has.map(({ name }) => name),
    name: "Everyday",
    things: THINGS,
  });

  page.waits(id, ...waits);
  await page.open(`#/setups/${id}`, { has, ...over });

  return id;
};

const twoFor = (machine: string) => [
  waitOf(machine, [CODEX], { by: "jo-example", id: "00000000000a" }),
  waitOf(machine, [GO], { by: "mint-example", id: "00000000000b" }),
];

describe("what waits for a machine that is off", () => {
  test("is counted on its line, and See lists each with who, when and until when", async () => {
    const { desk, mini } = fresh();

    await openWaiting([whole(desk), offline(half(mini))], twoFor(mini));
    expect(page.said()).toContain("2 wait");

    await page.press(`See what waits for ${mini}`);

    expect(dialog()?.textContent).toContain(`Waits for ${mini}`);
    expect(dialog()?.closest("ul")).toBeNull();
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toMatch(/^Codexjo-example, .+\. Until Jan 12Cancel$/u);
    expect(rows()[1]).toMatch(/^Gomint-example, .+\. Until Jan 12Cancel$/u);
  });

  test("goes from the list with Cancel, one row at a time", async () => {
    const { desk, mini } = fresh();

    const id = await openWaiting(
      [whole(desk), offline(half(mini))],
      twoFor(mini)
    );

    await page.press(`See what waits for ${mini}`);
    await page.press(`Cancel Codex for ${mini}`);

    expect(page.saves().at(-1)).toMatchObject({
      method: "DELETE",
      path: `/api/setups/${id}/waits/00000000000a`,
    });
    expect(rows()).toHaveLength(1);
    expect(document.activeElement?.textContent).toBe("Close");

    await page.press(`Cancel Go for ${mini}`);
    expect(dialog()?.textContent).toContain(`Nothing waits for ${mini} now.`);
  });

  test("says so where the machine had it before the Cancel", async () => {
    const { desk, mini } = fresh();

    const id = await openWaiting(
      [whole(desk), offline(half(mini))],
      twoFor(mini)
    );

    await page.press(`See what waits for ${mini}`);
    page.waits(id, ...twoFor(mini).slice(1));
    await page.press(`Cancel Codex for ${mini}`);

    expect(dialog()?.textContent).toContain(
      "Nothing with that id waits any more. The machine may have it by now."
    );
    expect(rows()).toHaveLength(1);
  });

  test.each(["viewer", "member"] as const)(
    "is there for a %s to read, without Cancel",
    async (as) => {
      const { desk, mini } = fresh();

      await openWaiting([whole(desk), offline(half(mini))], twoFor(mini), {
        as,
      });
      await page.press(`See what waits for ${mini}`);

      expect(rows()).toHaveLength(2);
      expect(page.find(`Cancel Codex for ${mini}`)).toBeUndefined();

      await page.press("Close");
      await page.press(`More actions for ${mini}`);
      expect(item("See what waits") ?? item("See what differs")).toBeDefined();
      expect(item("Give it what it lacks")).toBeUndefined();
    }
  );

  test("says why a try stopped, and which press gives it", async () => {
    const { desk, laptop } = fresh();

    await openWaiting(
      [whole(desk), half(laptop)],
      [
        waitOf(laptop, [GO], {
          state: "stopped",
          tries: 2,
          trouble: "could not install go: no space left on device.",
        }),
      ]
    );
    await page.press(`More actions for ${laptop}`);
    await choose("See what waits");

    expect(rows()[0]).toContain(
      `could not install go: no space left on device. The hub tries no more. Press Try again on the line of ${laptop}.`
    );
    expect(page.find(`Try again ${laptop}`)).toBeDefined();
  });
});

test("one press from the menu of a machine that is off has the hub keep what it lacks", async () => {
  const { desk, mini } = fresh();

  await openWaiting([whole(desk), offline(half(mini))], []);
  await page.press(`More actions for ${mini}`);
  await choose("Give it what it lacks");

  expect(question()?.textContent).toContain(
    `${mini} is offline, and gets what it lacks when it is back, until `
  );
  expect(page.gives()).toEqual([]);

  await agree();

  expect(page.gives()).toHaveLength(1);
  expect(page.gives()[0]).toMatchObject({ machines: [mini], restart: false });
  expect(page.copies()).toEqual([]);
  expect(page.said()).toMatch(/Offline.*\. 7 wait/u);
});

test("a machine that comes back gets what waited with no page that asks for it, and no session ends", async () => {
  const { desk, mini } = fresh();

  await openWaiting([whole(desk), offline(half(mini))], twoFor(mini));
  await page.hasNow([whole(desk), half(mini)]);
  await page.hears();

  expect(page.gives()).toEqual([]);
  expect(page.copies()).toMatchObject([
    { agents: [], restart: false, to: mini, tools: ["go"] },
  ]);
});
