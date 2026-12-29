import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);

const READERS = {
  ts: new Bun.Transpiler({ loader: "ts" }),
  tsx: new Bun.Transpiler({ loader: "tsx" }),
};

const fileOf = (path: string) =>
  ["ts", "tsx"]
    .map((end) => `${path.slice("@/".length)}.${end}`)
    .find((file) => existsSync(new URL(file, ROOT)));

const importsOf = (file: string) =>
  READERS[file.endsWith("x") ? "tsx" : "ts"]
    .scanImports(readFileSync(new URL(file, ROOT), "utf-8"))
    .flatMap(({ kind, path }) =>
      kind === "import-statement" && path.startsWith("@/")
        ? [fileOf(path) ?? path]
        : []
    );

const reachedFrom = (start: string) => {
  const reached = new Set([start]);

  for (const file of reached) {
    for (const next of file.endsWith(".css") ? [] : importsOf(file)) {
      reached.add(next);
    }
  }

  return reached;
};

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
