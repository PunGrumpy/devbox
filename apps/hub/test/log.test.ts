import { describe, expect, test } from "bun:test";

import { EMPTY_LOG } from "@/lib/install";
import type { Log } from "@/lib/install";
import { isSameRow, lineCount, linesOf, logRows } from "@/lib/log";

const log = (over: Partial<Log> = {}) =>
  ({
    ...EMPTY_LOG,
    lines: ["==> installing uv", "uv 0.9.2 is installed", "Done"],
    ...over,
  }) satisfies Log;

const texts = (rows: ReturnType<typeof logRows>) =>
  rows.map(({ pieces }) => pieces.map(({ text }) => text).join(""));

describe("the lines of a log", () => {
  test("the line still being written comes last", () => {
    expect(linesOf(log({ live: "Linking" }))).toEqual([
      "==> installing uv",
      "uv 0.9.2 is installed",
      "Done",
      "Linking",
    ]);
  });

  test("with nothing to find, every line shows under its number", () => {
    const rows = logRows(log(), "");

    expect(rows.map(({ number }) => number)).toEqual([1, 2, 3]);
    expect(texts(rows)).toEqual([...log().lines]);
    expect(rows.every(({ pieces }) => pieces.every((p) => !p.found))).toBe(
      true
    );
  });

  test("numbers count from the first line the machine wrote, past the lines the page let go", () => {
    expect(
      logRows(log({ dropped: 40 }), "").map(({ number }) => number)
    ).toEqual([41, 42, 43]);
  });

  test("finding keeps the lines that hold the words, in any case, under the numbers they had", () => {
    const rows = logRows(log(), "UV");

    expect(rows.map(({ number }) => number)).toEqual([1, 2]);
    expect(texts(rows)).toEqual(["==> installing uv", "uv 0.9.2 is installed"]);
  });

  test("a found line is cut where it matches, every time it matches", () => {
    expect(
      logRows(log({ lines: ["uv installs uv"] }), "uv")[0]?.pieces
    ).toEqual([
      { found: true, text: "uv" },
      { found: false, text: " installs " },
      { found: true, text: "uv" },
    ]);
  });

  test("what is typed is found as written, not read as a pattern", () => {
    const rows = logRows(log({ lines: ["a.b", "axb", "[ok] (1)"] }), ".");

    expect(texts(rows)).toEqual(["a.b"]);
    expect(texts(logRows(log({ lines: ["[ok] (1)"] }), "] ("))).toEqual([
      "[ok] (1)",
    ]);
  });

  test("a paste too long for a browser to make a pattern of is found as it is written", () => {
    const { RegExp: Whole } = globalThis;

    Object.assign(globalThis, {
      RegExp: class extends Whole {
        constructor(pattern: RegExp | string, flags?: string) {
          if (String(pattern).length > 32_000) {
            throw new SyntaxError("Regular expression too large");
          }

          super(pattern, flags);
        }
      },
    });

    const paste = "one two ".repeat(5000);
    const long = `> ${paste.toUpperCase()}<`;

    try {
      expect(logRows(log(), paste)).toEqual([]);
      expect(logRows(log({ lines: ["one two", long] }), paste)).toEqual([
        {
          number: 2,
          pieces: [
            { found: false, text: "> " },
            { found: true, text: paste.toUpperCase() },
            { found: false, text: "<" },
          ],
        },
      ]);
    } finally {
      globalThis.RegExp = Whole;
    }
  });

  test("a long paste is marked where it is, past letters that grow in lower case", () => {
    const paste = "One two ".repeat(200);

    expect(
      logRows(log({ lines: [`İİ ${paste}<`] }), paste.toUpperCase())[0]?.pieces
    ).toEqual([
      { found: false, text: "İİ " },
      { found: true, text: paste },
      { found: false, text: "<" },
    ]);
    expect(logRows(log({ lines: [`İ${paste}`] }), `İ${paste}`)).toHaveLength(1);
  });

  test("the line still being written can be found too", () => {
    expect(texts(logRows(log({ live: "Linking the shell" }), "link"))).toEqual([
      "Linking the shell",
    ]);
  });
});

test("a line reads the same until its text or what is found in it changes", () => {
  const [first] = logRows(log(), "");
  const [again] = logRows(log(), "");
  const [other] = logRows(log({ dropped: 1 }), "");
  const [found] = logRows(log(), linesOf(log())[0]?.slice(0, 3) ?? "");

  if (!first || !again || !other || !found) {
    throw new Error("the log has no lines");
  }

  expect(isSameRow(first, again)).toBe(true);
  expect(isSameRow(first, other)).toBe(false);
  expect(isSameRow(first, found)).toBe(false);
});

describe("the count of a log's lines", () => {
  test("says how many lines there are", () => {
    expect(lineCount(666, 666, false)).toBe("666 lines");
    expect(lineCount(1, 1, false)).toBe("1 line");
    expect(lineCount(0, 0, false)).toBe("0 lines");
  });

  test("while finding, says how many of them hold it", () => {
    expect(lineCount(3, 666, true)).toBe("3 of 666 lines");
    expect(lineCount(0, 1, true)).toBe("0 of 1 line");
  });
});
