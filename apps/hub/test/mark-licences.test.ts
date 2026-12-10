import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as simpleIcons from "simple-icons";
import { z } from "zod";

const HUB = fileURLToPath(new URL("..", import.meta.url));
const SOURCES = ["app", "components", "lib"];

const ALLOWED = new Set([
  "Apache-2.0",
  "CC-BY-4.0",
  "CC-BY-SA-2.5",
  "CC-BY-SA-3.0",
  "CC-BY-SA-4.0",
  "CC0-1.0",
  "MIT",
]);

const PACKAGE_LICENCE = "CC0-1.0";

const iconData = z.array(
  z.object({
    license: z.object({ type: z.string() }).optional(),
    slug: z.string(),
    title: z.string(),
  })
);

const dataPath = fileURLToPath(import.meta.resolve("simple-icons/icons.json"));
const data = iconData.parse(JSON.parse(readFileSync(dataPath, "utf-8")));

const { version } = z
  .object({ version: z.string() })
  .parse(
    JSON.parse(
      readFileSync(
        path.join(path.dirname(dataPath), "..", "package.json"),
        "utf-8"
      )
    )
  );

const SOURCE_FILES = SOURCES.flatMap((folder) =>
  readdirSync(path.join(HUB, folder), { encoding: "utf-8", recursive: true })
    .filter((file) => /\.tsx?$/u.test(file))
    .map((file) => readFileSync(path.join(HUB, folder, file), "utf-8"))
);

const IMPORT = /import\s*\{(?<names>[^}]*)\}\s*from\s*"simple-icons"/gu;
const ANY_IMPORT = /^import(?!\s+type\b)[^;]*from\s*"simple-icons[^"]*"/gmu;

const imported = () => {
  const named = SOURCE_FILES.flatMap((text) => [...text.matchAll(IMPORT)]);

  const names = named.flatMap((match) =>
    (match.groups?.names ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "")
  );

  return {
    names: [...new Set(names)].toSorted(),
    other:
      SOURCE_FILES.flatMap((text) => [...text.matchAll(ANY_IMPORT)]).length -
      named.length,
  };
};

const isIcon = (value: unknown): value is simpleIcons.SimpleIcon =>
  typeof value === "object" &&
  value !== null &&
  "slug" in value &&
  "title" in value;

const ICONS = new Map<string, unknown>(Object.entries(simpleIcons));

const marks = () =>
  imported().names.map((name) => {
    const icon = ICONS.get(name);

    if (!isIcon(icon)) {
      throw new Error(`${name} is not a simple-icons mark`);
    }

    const entry = data.find(({ slug }) => slug === icon.slug);

    return {
      name,
      licence: entry?.license?.type ?? PACKAGE_LICENCE,
      title: icon.title,
    };
  });

const noticeRows = () =>
  readFileSync(path.join(HUB, "NOTICE.md"), "utf-8")
    .split("\n")
    .filter((line) => line.startsWith("| ") && !line.startsWith("| ---"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim())
    )
    .filter(([, source = ""]) => source.includes("simple-icons"))
    .map(([titles = "", source = "", licence = ""]) => ({
      licence,
      source,
      titles: titles.split(", "),
    }));

describe("the simple-icons marks the page draws", () => {
  test("are found where the page imports them, each by name", () => {
    const { names, other } = imported();

    expect(other).toBe(0);
    expect(names).toContain("siUbuntu");
    expect(names).toContain("siDebian");
  });

  test("carry only a licence that allows drawing them on a page anyone may use", () => {
    const refused = marks()
      .filter(({ licence }) => !ALLOWED.has(licence))
      .map(({ licence, title }) => `${title} (${licence})`);

    expect(refused).toEqual([]);
  });

  test("are each listed in NOTICE.md under their own licence, from the installed simple-icons", () => {
    const rows = noticeRows();

    const unlisted = marks()
      .filter(
        ({ licence, title }) =>
          !rows.some(
            (row) =>
              row.titles.includes(title) &&
              row.source.includes(version) &&
              row.licence.includes(licence)
          )
      )
      .map(({ licence, title }) => `${title} (${licence})`);

    expect(unlisted).toEqual([]);
  });
});
