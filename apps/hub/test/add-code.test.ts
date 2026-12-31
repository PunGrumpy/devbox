import { describe, expect, test } from "bun:test";

import { reachedFrom } from "./support/reached";

const EVERY_PAGE = reachedFrom("components/hub.tsx");

const sharedOf = (entry: string) =>
  [...reachedFrom(entry)].filter(
    (file) => file.startsWith("components/") && EVERY_PAGE.has(file)
  );

describe("the code of Add", () => {
  test("comes later, and brings none of what every page loads but what a dialog is made of", () => {
    expect(EVERY_PAGE.has("components/add-things.tsx")).toBe(false);
    expect(reachedFrom("components/has-add.tsx")).toContain(
      "components/add-things.tsx"
    );
    expect(sharedOf("components/has-add.tsx").toSorted()).toEqual(
      sharedOf("components/dotfiles-dialog.tsx").toSorted()
    );
  });

  test("does not come with what a machine has, but once a person goes for the button", () => {
    expect(reachedFrom("components/has-code.ts")).not.toContain(
      "components/add-things.tsx"
    );
  });

  test("comes to New machine with its list of what it gets, and not with the form", () => {
    expect(EVERY_PAGE.has("components/new-gets.tsx")).toBe(false);
    expect(sharedOf("components/gets-code.ts")).toEqual([]);
  });

  test("is the one dialog of a machine, New machine and a setup", () => {
    expect(reachedFrom("components/setup-add.tsx")).toContain(
      "components/add-things.tsx"
    );
  });
});
