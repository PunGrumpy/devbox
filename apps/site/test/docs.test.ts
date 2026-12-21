import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { ROOT, anchorsOf, proseOf } from "./docs";

const DOCS = readdirSync(path.join(ROOT, "docs")).flatMap((name) =>
  name.endsWith(".md") ? [`docs/${name}`] : []
);

const linksOf = (file: string) =>
  [
    ...proseOf(file).matchAll(/\]\((?<md>[^)\s]+)\)|href="(?<html>[^"]+)"/gu),
  ].flatMap((match) => {
    const link = match.groups?.md ?? match.groups?.html ?? "";

    if (/^[a-z]+:/u.test(link)) {
      return [];
    }

    const [name = "", anchor] = link.split("#");

    const target = name === "" ? file : path.join(path.dirname(file), name);

    return [{ anchor, link, target }];
  });

const isBroken = ({ anchor, target }: { anchor?: string; target: string }) =>
  !existsSync(path.join(ROOT, target)) ||
  (anchor !== undefined && !anchorsOf(target).includes(anchor));

describe("the README and the docs", () => {
  test.each(["README.md", ...DOCS])("%s links only to what exists", (file) => {
    expect(
      linksOf(file).flatMap((link) => (isBroken(link) ? [link.link] : []))
    ).toEqual([]);
  });

  test("the index links to every page", () => {
    const linked = new Set(
      linksOf("docs/README.md").map(({ target }) => target)
    );

    expect(DOCS.filter((page) => !linked.has(page))).toEqual([
      "docs/README.md",
    ]);
  });
});
