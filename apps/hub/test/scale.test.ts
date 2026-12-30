import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf-8"
);

const factoryCss = ["factory", "look"]
  .map((name) =>
    readFileSync(new URL(`../components/${name}.css`, import.meta.url), "utf-8")
  )
  .join("\n");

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

const wornClasses = sources.flatMap(({ name, text }) =>
  [
    ...text.matchAll(
      /(?:className=\{?|const [A-Z_]+ =\s+)["`](?<classes>[^"`]*)["`]/gu
    ),
  ].flatMap((match) =>
    (match.groups?.classes ?? "").split(/\s+/u).map((word) => ({
      name,
      word: word.replace(/^(?:[^\s:]+:)+/u, ""),
    }))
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

const SPACE_REM = new Set([0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]);
const TYPE_REM = new Set([0.6875, 0.75, 0.8125, 0.875, 1, 1.25, 2]);

const remsIn = (value: string) =>
  value
    .split(/[\s(),]/u)
    .flatMap((word) =>
      word.endsWith("rem") ? [Math.abs(Number(word.slice(0, -3)))] : []
    );

const SIZES = new Set(["tiny", "xs", "nav", "sm", "base", "lg", "2xl"]);

const RADII = new Set([
  "chip",
  "frame",
  "full",
  "none",
  "panel",
  "row",
  "xs",
  "(--radius-icon)",
]);

const PAGE = ["page", "surface", "line", "fg", "muted"];

const STATE = ["destructive", "severity-warning"];

const COLOURS = new Set([...PAGE, ...STATE]);

const STANDS_ALONE = new Map([
  ["adding.tsx size-10", "closes a dialog, from its corner"],
  ["dotfiles-dialog.tsx size-10", "closes a dialog, from its corner"],
  ["area-switches.tsx h-5", "is a switch"],
  ["command.tsx size-6", "copies a command, from inside its box"],
  ["menu.tsx size-8", "opens the menu on a phone, in the corner of the bar"],
  ["data-toggle.tsx py-1", "is a developer's own, and not in the hub"],
]);

const LINE_HEIGHTS = new Set([
  "h-(--control)",
  "h-7",
  "size-(--control)",
  "size-7",
]);

const NOT_COLOURS = new Set([
  "balance",
  "center",
  "collapse",
  "current",
  "dashed",
  "dotted",
  "inset",
  "left",
  "none",
  "pretty",
  "right",
  "solid",
  "transparent",
  "x",
  "y",
  "r",
  "t",
  "b",
  ...SIZES,
]);

const VARIABLES = new Set([
  ...COLOURS,
  "hover",
  "focus",
  "anchor-width",
  "available-height",
  "bar",
  "control",
  "drawn-row",
  "ease-out",
  "ease-open",
  "fill",
  "measure",
  "page-x",
  "page-y",
  "radius-icon",
  "row",
  "speed-enter",
  "speed-pop",
  "speed-quick",
  "speed-side",
  "speed-turn",
  "stuck",
]);

const WIDTH = /^(?:[trblxy](?:-\d+)?|\d+|offset-\d+)$/u;

const colourOf = (word: string) => {
  const colour =
    /^(?:bg|text|border|ring|inset-ring|divide|outline|decoration|fill|stroke|caret)-(?<colour>[a-z][a-z0-9-]*)(?:\/\d+)?$/u.exec(
      word
    )?.groups?.colour ?? null;

  return colour === null || WIDTH.test(colour) ? null : colour;
};

const INSET = new Set(["(--page-x)", "(--page-y)"]);

const spacingOf = (word: string) => {
  if (word.startsWith("inset-ring")) {
    return null;
  }

  const step =
    /^-?(?:[mp][xytrblse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?)-(?<step>.+)$/u.exec(
      word
    )?.groups?.step ?? null;

  return step === null || INSET.has(step) ? null : step;
};

const themeColours = (block: string) =>
  [...block.matchAll(/--color-(?<colour>[a-z-]+):/gu)].map(
    (match) => match.groups?.colour
  );

describe("the hub's scale", () => {
  test("defines five page colours, two state colours and nothing else", () => {
    const theme = css.slice(
      css.indexOf("@theme inline"),
      css.indexOf(":root {", css.indexOf("@theme inline"))
    );

    expect(theme).toContain("--color-*: initial;");
    expect(themeColours(theme).filter((name) => name !== "*")).toEqual([
      ...PAGE,
      ...STATE,
    ]);

    const themed = css
      .split("\n")
      .filter((line) => line.includes(": light-dark("))
      .map((line) => line.trim().slice(2, line.trim().indexOf(":")));

    expect(themed).toEqual([...PAGE, ...STATE]);
  });

  test("uses only those colours, as named tokens", () => {
    const unknown = words.filter(({ word }) => {
      const colour = colourOf(word);

      return (
        colour !== null && !NOT_COLOURS.has(colour) && !COLOURS.has(colour)
      );
    });

    expect(unknown).toEqual([]);

    for (const { name, text } of sources) {
      const literal = /#[\da-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/iu.exec(
        text.replaceAll(/color: "#[\da-f]+"/gu, "")
      );

      expect({ literal: literal?.[0] ?? null, name }).toEqual({
        literal: null,
        name,
      });

      for (const match of text.matchAll(
        /(?:var|-)\(--(?<variable>[a-z-]+)/gu
      )) {
        const variable = match.groups?.variable ?? "";

        expect({ known: VARIABLES.has(variable), name, variable }).toEqual({
          known: true,
          name,
          variable,
        });
      }
    }
  });

  test("draws no gradient but the light that passes over a page that loads", () => {
    const [light = "", ...others] =
      css.match(/@utility passing-light \{.*?\n\}/gsu) ?? [];

    const drawn = css
      .replace(light, "")
      .replaceAll(/mask(?:-image)?:[^;]+;/gu, "");

    expect(others).toEqual([]);
    expect(light.match(/gradient\(/gu)).toHaveLength(1);
    expect(drawn).not.toMatch(/gradient\(/u);

    for (const { name, text } of sources) {
      const drawnText = text.replaceAll(
        /\[?mask(?:-image)?[-:]\[?[^\]\s]*\]/gu,
        ""
      );

      expect({ gradient: /gradient/u.test(drawnText), name }).toEqual({
        gradient: false,
        name,
      });
    }
  });

  test("sets the page's inset only to steps of the scale", () => {
    const insets = sources.flatMap(({ text }) =>
      [...text.matchAll(/--page-[xy]:(?<rem>[\d.]+)rem/gu)].map((match) =>
        String(Number(match.groups?.rem) * 4)
      )
    );

    expect(insets.length).toBeGreaterThan(0);

    for (const step of insets) {
      expect(SPACING).toContain(step);
    }
  });

  test("spaces everything on the spacing scale", () => {
    const offScale = words.filter(({ word }) => {
      const step = spacingOf(word);

      return step !== null && !SPACING.has(step);
    });

    expect(offScale).toEqual([]);
  });

  test("keeps the Factory page's own stylesheets to the same steps and corners", () => {
    const set = factoryCss.split("\n").flatMap((line) => {
      const [what = "", value = ""] = line.trim().replace(";", "").split(": ");

      return /^(?:gap|padding|margin|font-size|line-height|border-radius)/u.test(
        what
      )
        ? [{ value, what }]
        : [];
    });

    const off = set.filter(({ value, what }) =>
      what === "border-radius"
        ? !/^(?:var\(--radius-[a-z]+\)|50%|999px)$/u.test(value)
        : remsIn(value).some(
            (rem) => !(what === "font-size" ? TYPE_REM : SPACE_REM).has(rem)
          )
    );

    expect(set.length).toBeGreaterThan(30);
    expect(off).toEqual([]);
  });

  test("sets type only on the type scale", () => {
    for (const { name, word } of words) {
      const size =
        /^text-(?<size>\d?xl|xs|sm|base|lg|md)$/u.exec(word)?.groups?.size ??
        null;

      const onScale = size === null || SIZES.has(size);

      const arbitrary =
        /^(?:text|leading|tracking)-\[/u.test(word) ||
        /^text-\w+\/\[/u.test(word);

      const where = `${name}: ${word}`;

      expect({ arbitrary, onScale, where }).toEqual({
        arbitrary: false,
        onScale: true,
        where,
      });
    }
  });

  test("styles only classes a component wears", () => {
    const worn = new Set(words.map(({ word }) => word));

    const styled = [
      ...`${css}${factoryCss}`
        .replaceAll(/\/\*[\s\S]*?\*\/|url\([^)]*\)|@import[^;]+;/gu, "")
        .matchAll(/\.(?<name>[a-z][\w-]*)/gu),
    ].map((match) => match.groups?.name ?? "");

    expect(styled.length).toBeGreaterThan(0);
    expect(styled.filter((name) => !worn.has(name))).toEqual([]);
  });

  test("wears no class that the stylesheet leaves out", () => {
    const leftOut = [...css.matchAll(/@source not inline\("(?<names>[^"]+)"/gu)]
      .flatMap((match) => match.groups?.names?.split(/[{},]/u) ?? [])
      .filter((name) => name !== "");

    expect(leftOut).not.toEqual([]);
    expect(wornClasses.length).toBeGreaterThan(1000);

    expect(wornClasses.filter(({ word }) => leftOut.includes(word))).toEqual(
      []
    );
  });

  test("rounds corners only on the radius scale", () => {
    const offScale = words.filter(({ word }) => {
      const radius = /^rounded(?:-[trblse]{1,2})?-(?<radius>.+)$/u.exec(word)
        ?.groups?.radius;

      return radius !== undefined && !RADII.has(radius);
    });

    expect(offScale).toEqual([]);
  });

  test("gives a round button the height of its line, or the 28 px of a small one", () => {
    const pressed = sources.flatMap(({ name, text }) =>
      literals(text)
        .map((literal) => literal.split(/\s+/u))
        .filter(
          (classes) =>
            classes.includes("cursor-pointer") &&
            classes.includes("rounded-full")
        )
        .map((classes) => ({ classes, name }))
    );

    const ownHeights = pressed.flatMap(({ classes, name }) =>
      classes
        .filter(
          (word) =>
            /^(?:h|size|min-h|py)-/u.test(word) && !LINE_HEIGHTS.has(word)
        )
        .map((word) => `${name} ${word}`)
    );

    expect(pressed.length).toBeGreaterThan(20);
    expect(new Set(ownHeights)).toEqual(new Set(STANDS_ALONE.keys()));
  });
});
