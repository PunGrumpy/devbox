import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

const SOURCES = ["../app/", "../components/"].flatMap((folder) => {
  const url = new URL(folder, import.meta.url);

  return readdirSync(url)
    .filter((name) => /\.(?:css|tsx)$/u.test(name))
    .map((name) => ({ name, text: readFileSync(new URL(name, url), "utf-8") }));
});

const MOTION = [
  /active(?:\/[\w-]+)?:(?:[a-z-]+:)*-?\[?(?:scale|translate|rotate|transform)/u,
  /:active[^{}]*\{[^}]*(?:scale|translate|rotate|transform):(?!\s*none)/u,
  /whileTap/u,
];

const moves = (text: string) => MOTION.some((motion) => motion.test(text));

test("a press changes a control's fill and never its size or place, with no exception for one meant to feel tactile", () => {
  const moving = SOURCES.filter(({ text }) => moves(text));

  expect(moving.map(({ name }) => name)).toEqual([]);
});

test.each([
  "group-active/ssh:scale-95",
  "active:not-disabled:translate-y-px",
  "&:active { opacity: 1; scale: 0.94; }",
  ".key:active & { translate: 0 2px; }",
])("%s counts as moving", (text) => {
  expect(moves(text)).toBe(true);
});

test.each(["active:bg-fg/8", "&:active { translate: none; }"])(
  "%s does not",
  (text) => {
    expect(moves(text)).toBe(false);
  }
);

test("a finger's press paints what the pointer's hover does", () => {
  const css = SOURCES.find(({ name }) => name === "globals.css")?.text ?? "";
  const hover = css.slice(css.indexOf("@custom-variant hover"));

  expect(hover.slice(0, hover.indexOf("\n}"))).toMatch(
    /\(pointer: coarse\) \{\s*&:active \{\s*@slot;/u
  );
});

const utility = (name: string) => {
  const css = SOURCES.find((each) => each.name === "globals.css")?.text ?? "";
  const from = css.slice(css.indexOf(`@utility ${name} `));

  return from.slice(0, from.indexOf("\n}"));
};

describe("a row of the sidebar that is held", () => {
  const sidebar =
    SOURCES.find(({ name }) => name === "sidebar.tsx")?.text ?? "";

  test("looks like the current one, which looks like the others for as long", () => {
    expect(sidebar).toContain("hover:bg-fg/4 lit ");
    expect(utility("lit")).toMatch(
      /\(pointer: fine\) \{\s*&:is\(:active:hover, nav:not\(:has\(a:active:hover\)\) \[aria-current\]\)/u
    );
    expect(utility("lit")).toMatch(
      /not \(pointer: fine\) \{\s*&:is\(:active, nav:not\(:has\(a:active\)\) \[aria-current\]\)/u
    );
  });

  test("goes with no picture of its link under a mouse that slides off it", () => {
    expect(sidebar.match(/<PageLink/gu)?.length).toBe(
      sidebar.match(/draggable=\{false\}/gu)?.length ?? 0
    );
  });
});
