import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf-8"
);

const theme = css.slice(css.indexOf("@theme"), css.indexOf("[data-mock]"));

const sources = ["../components/", "../app/"].flatMap((folder) => {
  const url = new URL(folder, import.meta.url);

  return readdirSync(url)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => ({ name, text: readFileSync(new URL(name, url), "utf-8") }));
});

const literals = (text: string) =>
  [
    ...text.matchAll(/"(?<literal>[^"\n]*)"/gu),
    ...text.matchAll(/`(?<literal>[^`]*)`/gu),
  ].map((match) => match.groups?.literal ?? "");

const words = sources.flatMap(({ name, text }) =>
  literals(text).flatMap((literal) =>
    literal
      .split(/[\s"{}$]+/u)
      .map((word) => word.replace(/^(?:[\w-]+:)+/u, ""))
      .filter((word) => word !== "")
      .map((word) => ({ name, word }))
  )
);

const SPACING = new Set([
  "0",
  "px",
  "auto",
  "1",
  "2",
  "3",
  "4",
  "6",
  "8",
  "12",
  "16",
  "24",
  "32",
]);

const SIZES = new Set(["xs", "sm", "base", "lg", "2xl", "3xl", "4xl"]);

const COLOURS = new Set(["page", "surface", "line", "fg", "muted"]);

const NOT_COLOURS = new Set([
  "balance",
  "center",
  "dashed",
  "inset",
  "left",
  "right",
  "x",
  "y",
  "r",
  "t",
  "b",
  ...SIZES,
]);

const colourOf = (word: string) =>
  /^(?:bg|text|border|ring|divide|outline)-(?<colour>[a-z][a-z0-9-]*)(?:\/\d+)?$/u.exec(
    word
  )?.groups?.colour ?? null;

const spacingOf = (word: string) =>
  /^-?(?:[mp][xytrblse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?)-(?<step>.+)$/u.exec(
    word
  )?.groups?.step ?? null;

describe("the page's scale", () => {
  test("defines five colours and nothing else", () => {
    const colours = [
      ...theme.matchAll(/--color-(?<colour>[a-z-]+):\s*#/gu),
    ].map((match) => match.groups?.colour);

    expect(colours).toEqual(["page", "surface", "line", "fg", "muted"]);
    expect(theme).toContain("--color-*: initial;");
  });

  test("uses only the five colours, as named tokens", () => {
    for (const { name, word } of words) {
      const colour = colourOf(word);

      if (colour !== null && !NOT_COLOURS.has(colour)) {
        const where = `${name}: ${word}`;

        expect({ known: COLOURS.has(colour), where }).toEqual({
          known: true,
          where,
        });
      }
    }

    for (const { name, text } of sources) {
      const literal = /#[\da-f]{3,8}\b|rgba?\(/iu.exec(
        text.replace(/themeColor: "#[\da-f]+"/u, "")
      );

      expect({ literal: literal?.[0] ?? null, name }).toEqual({
        literal: null,
        name,
      });
    }
  });

  test("spaces everything on the spacing scale", () => {
    for (const { name, word } of words) {
      const step = spacingOf(word);
      const where = `${name}: ${word}`;

      if (step !== null) {
        expect({ onScale: SPACING.has(step), where }).toEqual({
          onScale: true,
          where,
        });
      }
    }
  });

  test("sets type only on the type scale", () => {
    for (const { name, word } of words) {
      const size =
        /^text-(?<size>\d?xl|xs|sm|base|lg|md)$/u.exec(word)?.groups?.size ??
        null;

      const onScale = size === null || SIZES.has(size);
      const arbitrary = /^(?:text|leading|tracking)-\[/u.test(word);
      const where = `${name}: ${word}`;

      expect({ arbitrary, onScale, where }).toEqual({
        arbitrary: false,
        onScale: true,
        where,
      });
    }
  });
});
