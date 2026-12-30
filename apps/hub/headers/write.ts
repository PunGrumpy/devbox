import path from "node:path";

import { HEADERS_FILE } from "../../../packages/cli/src/hub/headers";
import { pageHeadersFile } from "./policy";

const OUT = path.join(import.meta.dir, "../out");

const pages = await Promise.all(
  [...new Bun.Glob("**/*.html").scanSync(OUT)]
    .toSorted()
    .map(async (page) => await Bun.file(path.join(OUT, page)).text())
);

if (pages.length === 0) {
  throw new Error("The page has no HTML, so nothing says what it runs.");
}

await Bun.write(path.join(OUT, HEADERS_FILE), pageHeadersFile(pages));
