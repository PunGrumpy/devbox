import { describe, expect, test } from "bun:test";

import { applied, NO_EDITS, NOTHING, withFile } from "@/lib/dotfiles-draft";
import {
  fileRows,
  firstOf,
  sentenceOf,
  sizeText,
  whatOf,
} from "@/lib/dotfiles-files";

const BASE = {
  ...NOTHING,
  files: [
    { path: ".gitconfig", runs: false, text: "[user]\n" },
    { path: ".tmux.conf", runs: false, text: "set -g mouse on\n" },
    { path: ".zshrc", runs: false, text: "true\n" },
  ],
};

describe("the files of a set", () => {
  test("say how each differs from the version it came from, with those taken out", () => {
    const added = withFile(BASE, NO_EDITS, ".vimrc", { runs: false, text: "" });

    const changed = withFile(BASE, added, ".zshrc", {
      runs: false,
      text: "false\n",
    });

    const edits = withFile(BASE, changed, ".gitconfig", null);

    expect(
      fileRows(BASE, applied(BASE, edits), edits).map(({ file, standing }) => [
        file.path,
        standing,
      ])
    ).toEqual([
      [".gitconfig", "gone"],
      [".tmux.conf", "same"],
      [".vimrc", "new"],
      [".zshrc", "changed"],
    ]);
  });

  test.each([
    ["", "Empty"],
    ["one", "1 line"],
    ["one\n", "1 line"],
    ["one\ntwo", "2 lines"],
    ["\n\n", "2 lines"],
    ["ก".repeat(70_000), "205 KB"],
  ])("say how large they are: %#", (text, size) => {
    expect(sizeText(text)).toBe(size);
  });

  test("fold away two or more, and never one alone", () => {
    expect([4, 5, 6, 7].map((count) => firstOf(count, 5))).toEqual([
      4, 5, 6, 5,
    ]);
  });
});

test("a version that says nothing says so, and one that hides letters shows them", () => {
  expect(whatOf({ what: "" })).toBe("Nothing said");
  expect(whatOf({ what: "a\u{202E}b" })).not.toContain("\u{202E}");
});

test("what a version says ends once, however its author ended it", () => {
  expect(
    ["", "New prompt", "New prompt.", "Is it purple?", "At last!"].map((what) =>
      sentenceOf({ what })
    )
  ).toEqual([
    "Nothing said.",
    "New prompt.",
    "New prompt.",
    "Is it purple?",
    "At last!",
  ]);
});
