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

const SHARED = [
  "lib/accounts.ts",
  "lib/agents.ts",
  "lib/buckets.ts",
  "lib/copy-ask.ts",
  "lib/count.ts",
  "lib/machines.ts",
  "lib/marks.ts",
  "lib/recipe.ts",
  "lib/same.ts",
  "lib/sign-ins.ts",
  "lib/skills.ts",
  "lib/stations.ts",
  "lib/work.ts",
];

test("the Factory page's code imports only these of the files every page loads, so that no other page grows for it", () => {
  const others = reachedFrom("components/hub.tsx");
  const own = reachedFrom("components/factory-code.ts");

  expect(others.has("components/factory-page.tsx")).toBe(false);
  expect(own.has("components/factory-page.tsx")).toBe(true);
  expect([...own].filter((file) => others.has(file)).toSorted()).toEqual(
    SHARED
  );
});
