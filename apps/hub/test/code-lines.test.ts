import { describe, expect, test } from "bun:test";

import { LONGEST_COLORED, measured, rangeOf } from "@/lib/code-lines";
import { tokensOf } from "@/lib/code-tokens";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";

const SEEDS = Array.from({ length: 300 }, (_, seed) => [seed]);

const PIECES = [
  "alias gs='git status -sb'",
  "# a note",
  '"a \\" b"',
  "'",
  '"',
  "[hostname]",
  "\t",
  " ",
  "=",
  "งาน",
  "名前",
  "\u{1F600}",
  "<img src=x onerror=alert(1)>",
  "for",
  "export",
] as const;

const PATHS = [
  ".zshrc",
  ".local/bin/to-main",
  ".config/starship.toml",
  ".gitconfig",
  ".vimrc",
  "AGENTS.md",
] as const;

const lineOf = (random: Random) =>
  Array.from({ length: random.int(8) }, () => random.pick(PIECES)).join("");

const fileOf = (random: Random) =>
  Array.from({ length: 1 + random.int(8) }, () => lineOf(random)).join("\n");

describe("the colors of a line", () => {
  test.each(SEEDS)("leave every letter in its place: seed %d", (seed) => {
    const random = seeded(seed);
    const line = lineOf(random);
    const tokens = tokensOf(random.pick(PATHS), line);

    expect(tokens.map(({ says }) => says).join("")).toBe(line);
    expect(
      tokens.map(({ at, says }) => line.slice(at, at + says.length))
    ).toEqual(tokens.map(({ says }) => says));
  });

  test.each([
    [".zshrc", "alias gs='git status' # short", ["word", "text", "note"]],
    [".zshrc", "echo a#b", []],
    [".config/starship.toml", "[git_branch]", ["head"]],
    [".config/starship.toml", 'style = "green"', ["text"]],
    ["AGENTS.md", "# for if done", []],
    [".zshrc", `# ${"x".repeat(2000)}`, []],
  ])("in %s, %s has %j", (path, line, kinds) => {
    const found: string[] = tokensOf(path, line).flatMap(({ kind }) =>
      kind === "plain" ? [] : [kind]
    );

    expect(found).toEqual(kinds);
  });
});

const widthOf = (line: string) => measured(line.replaceAll("\n", "")).letters;

describe("the lines of a file", () => {
  test.each(SEEDS)("take the room of the widest: seed %d", (seed) => {
    const text = fileOf(seeded(seed));
    const { letters, lines } = measured(text);

    expect(lines.join("\n")).toBe(text);
    expect(letters).toBe(Math.max(...lines.map(widthOf)));
  });

  test("count a tab as four letters and a wide one as two", () => {
    expect(measured("ab\n\ta\n名前名").letters).toBe(6);
  });

  test("lose their colors where one of them is very long", () => {
    expect(measured("x".repeat(LONGEST_COLORED)).isColored).toBe(true);
    expect(measured(`a\n${"x".repeat(LONGEST_COLORED + 1)}`).isColored).toBe(
      false
    );
  });

  test.each(SEEDS)("are each where they are said to be: seed %d", (seed) => {
    const text = fileOf(seeded(seed));
    const lines = text.split("\n");

    expect(
      lines.map((_, at) => {
        const { from, to } = rangeOf(text, at + 1);

        return text.slice(from, to).replace("\n", "");
      })
    ).toEqual(lines);
    expect(rangeOf(text, lines.length + 1)).toEqual({
      from: text.length,
      to: text.length,
    });
  });
});
