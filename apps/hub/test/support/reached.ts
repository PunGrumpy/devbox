import { existsSync, readFileSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url);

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

/** The files of the hub that `start` brings with it, `start` too, without what it asks for later. */
export const reachedFrom = (start: string) => {
  const reached = new Set([start]);

  for (const file of reached) {
    for (const next of file.endsWith(".css") ? [] : importsOf(file)) {
      reached.add(next);
    }
  }

  return reached;
};
