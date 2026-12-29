import { describe, expect, test } from "bun:test";

import { reachedFrom } from "./support/reached";

const SHARED = [
  "lib/buckets.ts",
  "lib/count.ts",
  "lib/disk-size.ts",
  "lib/machines.ts",
  "lib/recipe.ts",
  "lib/same.ts",
  "lib/skills.ts",
  "lib/storage-brief.ts",
];

const others = reachedFrom("components/hub.tsx");

describe("a page that is not Storage does not grow for it", () => {
  test.each([
    ["the page", "components/storage-code.ts", "components/storage-page.tsx"],
    [
      "what a press on Clear space opens",
      "components/clear-code.ts",
      "components/clear-asked.tsx",
    ],
    [
      "what a machine’s own page says",
      "components/machine-room-code.ts",
      "components/machine-room.tsx",
    ],
  ])(
    "the code of %s comes later, and imports only these of the files every page loads",
    (_, start, holds) => {
      const own = reachedFrom(start);

      expect(others.has(holds)).toBe(false);
      expect(own.has(holds)).toBe(true);
      expect([...own].filter((file) => others.has(file)).toSorted()).toEqual(
        SHARED
      );
    }
  );
});

test("the switches for the sidebar's pages come later too, and import nothing that every page loads", () => {
  const switches = "components/area-switches.tsx";

  expect(others.has(switches)).toBe(false);
  expect([...reachedFrom(switches)].filter((file) => others.has(file))).toEqual(
    []
  );
});
