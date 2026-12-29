import { expect, test } from "bun:test";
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

const EARLY = [
  "components/dotfiles-frame.tsx",
  "components/dotfiles-tab.tsx",
  "components/setups-frame.tsx",
  "lib/dotfiles-forget.ts",
  "lib/dotfiles-names.ts",
  "lib/setups-tabs.ts",
];

test("the pages about setups come later, and every other page loads only these of what they are made of", () => {
  const others = reachedFrom("components/hub.tsx");
  const own = reachedFrom("components/setups-page.tsx");

  expect(others.has("components/setups-page.tsx")).toBe(false);
  expect(own.has("components/setup-walk.tsx")).toBe(true);
  expect(
    [...own]
      .filter(
        (file) => others.has(file) && /\/(?:setups?-|dotfiles)/u.test(file)
      )
      .toSorted()
  ).toEqual(EARLY);
});
