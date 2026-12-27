import { expect, test } from "bun:test";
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
