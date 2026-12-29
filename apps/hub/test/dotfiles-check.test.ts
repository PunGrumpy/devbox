import { describe, expect, test } from "bun:test";

import { checkFile } from "@/lib/dotfiles-check";

const LINE = "export API_TOKEN=made-up-words";
const KEY = ["ghp", "A1b2C3d4".repeat(4)].join("_");

const found = (
  text: string,
  {
    fine = [],
    path = ".zshrc",
    was,
  }: { fine?: readonly string[]; path?: string; was?: string } = {}
) =>
  checkFile({ fine, path, text, was }).map(
    ({ isAsked, isStop, line }) => [line, isStop, isAsked] as const
  );

describe("what is wrong with a file", () => {
  test("is nothing in one that is right", () => {
    expect(found("alias gs='git status -sb'\n")).toEqual([]);
    expect(found('format = "$all"\n', { path: "starship.toml" })).toEqual([]);
  });

  test("is a line that may be a secret, until the person says it is none", () => {
    expect(found(`true\n${LINE}\n`)).toEqual([[2, true, true]]);
    expect(found(`true\n${LINE}\n`, { fine: [LINE] })).toEqual([]);
    expect(found(`true\n${LINE}\n`, { was: `${LINE}\n` })).toEqual([]);
  });

  test("is a key whatever the person says of it", () => {
    const line = `export GH=${KEY}`;

    expect(found(`${LINE}\n${line}\n`, { fine: [line] })).toEqual([
      [2, true, false],
      [1, true, true],
    ]);
  });

  test("never quotes the secret", () => {
    const said = checkFile({
      fine: [],
      path: ".zshrc",
      text: `export GH=${KEY}\n${LINE}\n`,
      was: "",
    });

    expect(JSON.stringify(said)).not.toContain(KEY);
    expect(JSON.stringify(said)).not.toContain("made-up-words");
  });

  test("is a line of a .toml that no reader takes, which stops no save", () => {
    expect(found("a = 1\nb = \n", { path: ".config/starship.toml" })).toEqual([
      [2, false, false],
    ]);
    expect(found("a = 1\nb = \n", { path: ".config/a.conf" })).toEqual([]);
  });

  test("is a character that does not show, where this person put it", () => {
    expect(found("a\nb\u{200B}\n")).toEqual([[2, false, false]]);
    expect(found("a\nb\u{200B}\n", { was: "b\u{200B}" })).toEqual([]);
    expect(found("\ta\r\n")).toEqual([]);
  });

  test("is all of it where no set may hold it", () => {
    expect(found(`${LINE}\0`)).toEqual([[null, true, false]]);
  });
});
