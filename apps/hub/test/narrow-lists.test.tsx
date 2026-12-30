import { afterEach, describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";

import { bonesOf } from "../bones/bone";
import { database, databaseMachine } from "./support/databases";
import { livePage, machine } from "./support/live-page";
import { project, release } from "./support/projects";
import { change } from "./support/record";
import { settle } from "./support/step";

const { show } = livePage(
  390,
  844,
  async (path) =>
    await Promise.resolve(
      path === "/api/record"
        ? {
            body: JSON.stringify({
              next: null,
              rows: [
                change(2, { about: { project: "shop" }, action: "deploy" }),
                change(1, { outcome: "failed" }),
              ],
            }),
            status: 200,
          }
        : null
    )
);

const LISTS = [
  "machines",
  "projects",
  "releases",
  "domains",
  "databases",
  "backups",
  "activity",
];

const SHOP = project("shop", {
  releases: [release("2"), release("1", { outcome: "failed", step: "build" })],
});

const fleet = [
  databaseMachine("edge-7", [database("shop-db")]),
  machine("mini-5", { spoke: null, state: "offline" }),
] satisfies readonly Machine[];

const marksOf = (row: Element) =>
  [...row.querySelectorAll<HTMLElement>(":scope > *")]
    .flatMap((cell) => cell.dataset.narrow ?? [])
    .toSorted();

const rowsHere = () =>
  [...document.querySelectorAll(".flush-table tbody tr")].filter(
    ({ children }) => children.length > 1
  );

afterEach(() => {
  window.location.hash = "";
});

const expectTwoLines = () => {
  const marks = rowsHere().map(marksOf);

  expect(marks).not.toBeEmpty();

  for (const each of marks) {
    expect(each.filter((mark) => mark !== "about")).toEqual([
      "fact",
      "name",
      "state",
    ]);
    expect(each.filter((mark) => mark === "about").length).toBeLessThan(2);
  }
};

describe("a row of a list on a phone says its name, its state and one fact", () => {
  test.each(LISTS)("on %s", async (page) => {
    await show(`#/${page}`, fleet, [], "signed-in", "owner", {
      phase: "ready",
      projects: [SHOP],
    });
    await settle();

    expectTwoLines();
  });

  test.each(LISTS)("on %s while it loads, as blocks", async (page) => {
    await show(`#/${page}`, fleet, [], "signed-in", "owner", {
      phase: "ready",
      projects: [SHOP],
    });
    await settle();

    const blocks = bonesOf(document.body);

    document.body.replaceChildren(
      new DOMParser().parseFromString(blocks, "text/html").body
    );

    expectTwoLines();
  });
});

test("a certificate's words are cut where a phone has no room for them", async () => {
  await show("#/domains", fleet, [], "signed-in", "owner", {
    phase: "ready",
    projects: [SHOP],
  });
  await settle();

  const states = rowsHere().map((row) =>
    row.querySelector("[data-narrow=state]")
  );

  expect(states).not.toBeEmpty();

  for (const state of states) {
    expect(state?.textContent).not.toBe("");
    expect(state?.querySelector("[data-clipped]")?.textContent).toBe(
      state?.textContent ?? ""
    );
  }
});
