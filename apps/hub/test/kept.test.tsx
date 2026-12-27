import { afterEach, describe, expect, test } from "bun:test";

import { createMemory } from "@/lib/kept";

import { livePage } from "./support/live-page";
import { step } from "./support/step";
import { endVisits, visit } from "./support/visit";

const { show } = livePage(1280);

const field = () => {
  const input = document.querySelector<HTMLInputElement>(
    'main input[type="search"]'
  );

  if (input === null) {
    throw new Error("The page has no search.");
  }

  return input;
};

const type = async (text: string) => {
  await step(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
};

afterEach(() => {
  endVisits();
});

describe("what a page keeps for the way back", () => {
  test("is the search that was typed, on the visit that Back returns to", async () => {
    visit("first");
    await show("#/machines");
    await type("edge");

    visit("second");
    await show("#/topology");
    visit("first");
    await show("#/machines");

    expect(field().value).toBe("edge");
  });

  test("is not carried to a new visit of the same page", async () => {
    visit("third");
    await show("#/machines");
    await type("edge");

    visit("fourth");
    await show("#/topology");
    visit("fifth");
    await show("#/machines");

    expect(field().value).toBe("");
  });

  test("is nothing in a browser that does not name its history", async () => {
    visit(null);
    await show("#/machines");
    await type("edge");
    await show("#/topology");
    await show("#/machines");

    expect(field().value).toBe("");
  });

  test("is let go, oldest first, once there is more than it holds", () => {
    let place = "a";
    const kept = createMemory<string>(() => place, 2);

    for (const next of ["a", "b", "c"]) {
      place = next;
      kept.keep("search", next);
    }

    expect(kept.read("search")).toBe("c");
    place = "b";
    expect(kept.read("search")).toBe("b");
    place = "a";
    expect(kept.read("search")).toBeUndefined();
  });

  test.each([
    "https://made-up:word@github.com/example/web",
    "https://made-up-token@github.com/example/web",
    "https://made-up:wor",
    "made-up:word@github.com/example/web",
    "made-up-token@github.com/example/web",
    "postgres://made-up:word@db.example.com/shop",
    "https://git.example.com/web?private_token=made-up",
  ])("is never an address with a login in it, such as %s", (typed) => {
    const kept = createMemory<{ readonly name: string; readonly url: string }>(
      () => "a"
    );

    kept.keep("form", { name: "web", url: "https://github.com/example/web" });
    kept.keep("form", { name: "web", url: typed });

    expect(kept.read("form")).toBeUndefined();
  });

  test.each([
    "git@github.com:example/web.git",
    "https://git.example.com:8443/example/web",
    "https://github.com/example/web?tab=readme",
    "ghcr.io/example/web:1@sha256:0a1b2c3d",
    "localhost:5000/web:1",
    "someone@example.com",
  ])("is still an address without one, such as %s", (typed) => {
    const kept = createMemory<{ readonly url: string }>(() => "a");

    kept.keep("form", { url: typed });

    expect(kept.read("form")).toEqual({ url: typed });
  });
});
