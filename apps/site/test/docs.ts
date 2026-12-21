import { readFileSync } from "node:fs";
import path from "node:path";

export const ROOT = path.join(import.meta.dir, "..", "..", "..");

/** The text of a file in this repo, by its path from the root. */
export const read = (file: string) =>
  readFileSync(path.join(ROOT, file), "utf-8");

/** A page without its fenced code, where a `#` is a comment and not a heading. */
export const proseOf = (file: string) =>
  read(file).replaceAll(/^ *```[\s\S]*?^ *```$/gmu, "");

/** The anchors GitHub gives a page's headings, in order. */
export const anchorsOf = (file: string) =>
  [...proseOf(file).matchAll(/^#+ (?<heading>.+)$/gmu)].map((match) =>
    (match.groups?.heading ?? "")
      .toLowerCase()
      .replaceAll(/[^\p{Letter}\p{Number}_ -]/gu, "")
      .replaceAll(" ", "-")
  );
