import { describe, expect, test } from "bun:test";

import {
  entriesIn,
  MAX_SECRET_BYTES,
  nameProblem,
  valueProblem,
} from "@/lib/env-file";

const LINES = [
  "# the shop",
  "DATABASE_URL=postgres://shop@db.example.com/shop?a=b",
  "",
  "export SESSION_SECRET = made up words # a note",
  'GREETING="hello # not a note" # a note',
  "RAW='$NOT_READ'",
  "COLOUR=#fff",
  "EMPTY=",
].join("\r\n");

describe("a pasted .env", () => {
  test("is a secret for each line, without its quotes and notes", () => {
    expect(entriesIn(LINES)).toEqual([
      {
        name: "DATABASE_URL",
        value: "postgres://shop@db.example.com/shop?a=b",
      },
      { name: "SESSION_SECRET", value: "made up words" },
      { name: "GREETING", value: "hello # not a note" },
      { name: "RAW", value: "$NOT_READ" },
      { name: "COLOUR", value: "#fff" },
      { name: "EMPTY", value: "" },
    ]);
  });

  test("keeps the last of a name that is there twice", () => {
    expect(entriesIn("A=1\nB=2\nA=3")).toEqual([
      { name: "B", value: "2" },
      { name: "A", value: "3" },
    ]);
  });

  test("reads a value on many lines, which a machine then does not take", () => {
    const read = entriesIn('KEY="first\nsecond"\nNEXT=1\nBREAK="a\\nb"');

    expect(read).toEqual([
      { name: "KEY", value: "first\nsecond" },
      { name: "NEXT", value: "1" },
      { name: "BREAK", value: "a\nb" },
    ]);
    expect(valueProblem(read?.[0]?.value ?? "")).toContain("one line");
  });

  test("takes the escapes out of double quotes, and leaves any other backslash", () => {
    const text = String.raw`JSON="{\"a\": 1}"
PATH_IN="C:\\new"
COST="\$5"
MATCH="\d+"
SINGLE='\"\n'`;

    expect(entriesIn(text)).toEqual([
      { name: "JSON", value: '{"a": 1}' },
      { name: "PATH_IN", value: String.raw`C:\new` },
      { name: "COST", value: "$5" },
      { name: "MATCH", value: String.raw`\d+` },
      { name: "SINGLE", value: String.raw`\"\n` },
    ]);
  });

  test.each([
    "a sentence",
    "",
    "# only a note",
    "A=1\nand then words",
    'A="never closed',
    'A="closed" then words',
    "https://example.com/?a=b",
  ])("is not one in %j", (text) => {
    expect(entriesIn(text)).toBeNull();
  });
});

describe("what a machine takes for a secret", () => {
  test("is a name an env file can have", () => {
    expect(nameProblem("_KEY_2")).toBeUndefined();
    expect(nameProblem("")).toBe("Give it a name.");
    expect(nameProblem("2KEY")).toContain("DATABASE_URL");
    expect(nameProblem("A".repeat(65))).toContain("64 at most");
  });

  test("is one line that is not too long, in bytes", () => {
    expect(valueProblem("made up")).toBeUndefined();
    expect(valueProblem("")).toBe("Give it a value.");
    expect(valueProblem("値".repeat(MAX_SECRET_BYTES / 2))).toContain(
      String(MAX_SECRET_BYTES)
    );
  });
});
