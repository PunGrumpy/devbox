import { expect, test } from "bun:test";

import { reachedFrom } from "./support/reached";

test("what a machine has comes later, and imports no component that every page loads", () => {
  const others = reachedFrom("components/hub.tsx");
  const own = [...reachedFrom("components/has-code.ts")];

  expect(others.has("components/has.tsx")).toBe(false);
  expect(own).toContain("components/has.tsx");

  expect(
    own.filter((file) => file.startsWith("components/") && others.has(file))
  ).toEqual([]);
});
