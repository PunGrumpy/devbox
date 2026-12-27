import { describe, expect, test } from "bun:test";

import { namesIn } from "../src/hub/env-names.ts";

const WRAPPED = "madeUpValue0".repeat(5).padEnd(64, "x");
const BEGIN = "-----BEGIN RSA PRIVATE KEY-----";
const END = "-----END RSA PRIVATE KEY-----";

const ONE_LINE: readonly (readonly [string, string])[] = [
  ["a key that is only begun", `KEY=${BEGIN}...`],
  ["a quoted key that is only begun", `KEY="${BEGIN}...`],
  ["an apostrophe before a year", "KEY='90s"],
  ["a quote nobody closed", 'KEY="My app'],
  ["a path that ends with an escaped backslash", String.raw`KEY="C:\\data\\"`],
  ["a path in single quotes", String.raw`KEY='C:\data\'`],
  ["an apostrophe in a word", "KEY=Ann's app"],
  ["a quote in a comment", "KEY=x # don't"],
  ["an empty value", 'KEY=""'],
  ["a template", "KEY={{ token }}"],
  ["a brace nobody closed", "KEY={token"],
  ["three quotes nobody closed", 'KEY="""My app'],
];

const MANY_LINES: readonly (readonly [string, string])[] = [
  ["a quoted value", 'KEY="made\nmadeUp=\nup"'],
  ["a value whose last line ends with =", 'KEY="made\nmadeUp1="'],
  [
    "a quoted value with an escaped quote",
    String.raw`KEY="made
is \"made up
madeUp=
up"`,
  ],
  ["a value in backticks", "KEY=`made\nmadeUp=\n`"],
  ["a value in three quotes", 'KEY="""\nmade 5" up\nmadeUp=\n"""'],
  ["a quote after the value began", 'KEY=pre"made\nmadeUp=\nup"'],
  ["a shell string", "KEY=$'made\nmadeUp=\nup'"],
  ["a key", `KEY=${BEGIN}\nmadeUp==\nmadeUp1=\n${END}`],
  ["a key on the next line", `KEY=\n${BEGIN}\nmadeUp1=\n${END}`],
  ["a key that never ends", `KEY=${BEGIN}\n${WRAPPED}\nmadeUpValue=`],
  ["a short key that never ends", `KEY=${BEGIN}\nmadeUpValue=`],
  ["base64 on many lines", `KEY=${WRAPPED}\n${WRAPPED}\nmadeUpValue=`],
  ["base64 from the next line on", `KEY=\n${WRAPPED}\nMADEUP1=`],
  ["the end of base64", "KEY=madeUp\nmadeUp=="],
  ["one long line of base64", `KEY=\n${WRAPPED.slice(1)}=`],
  ["JSON", 'KEY={\n  "a": {\n madeUp=\n  }\n}'],
  ["a list", "KEY=[\nmadeUp=\n]"],
];

const AFTER = [
  "NEXT=1",
  "NAME='app'",
  'GREETING="hi"',
  'NOTE="don\'t"',
  `CERT="${BEGIN}\nmadeUp1=\n${END}"`,
  "# don't",
  "LAST=",
];

const THEN = ["NEXT", "NAME", "GREETING", "NOTE", "CERT", "LAST"];

describe("the names an env file sets", () => {
  test("an env file gives each name once, and no comment, value or PORT", () => {
    expect(
      namesIn(
        [
          "# SECRET=no",
          "DATABASE_URL=postgres://x?a=b",
          "export API_KEY = 'k'",
          "API_KEY=again",
          "PORT=3000",
          "1BAD=x",
          "with space=x",
          `${"A".repeat(65)}=x`,
          "",
        ].join("\r\n")
      )
    ).toEqual(["DATABASE_URL", "API_KEY"]);
  });

  test.each([...ONE_LINE, ...MANY_LINES])(
    "go on after %s, and hold no part of a value",
    (_what, text) => {
      expect(namesIn([text, ...AFTER].join("\n"))).toEqual(["KEY", ...THEN]);
    }
  );

  test.each([
    ["my-key", 'my-key="made\nmadeUp=\nup"'],
    ["spring.key", 'spring.key="made\nmadeUp=\nup"'],
    ["no name", `${BEGIN}\nmadeUp1=\n${END}`],
  ])("hold no part of a value of %s", (_what, text) => {
    expect(namesIn([text, ...AFTER].join("\n"))).toEqual(THEN);
  });

  test("an apostrophe in a word opens no value, though a quote is alone further on", () => {
    expect(namesIn("KEY=Ann's app\nLONG='\nmadeUp=\n'\nLAST=")).toEqual([
      "KEY",
      "LONG",
      "LAST",
    ]);
  });

  test("a placeholder leaves the names under it, also one with no value", () => {
    expect(
      namesIn(`KEY=${BEGIN}...\nSECRET1=\nHASH=${"0a".repeat(32)}\nURL=`)
    ).toEqual(["KEY", "SECRET1", "HASH", "URL"]);
  });

  test("a file of quotes that never close is read in one go", () => {
    const lines = Array.from({ length: 40_000 }, (_, at) => `A${at}='x {`);

    expect(namesIn(lines.join("\n"))).toHaveLength(100);
  });
});
