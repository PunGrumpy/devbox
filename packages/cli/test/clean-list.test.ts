import { describe, expect, test } from "bun:test";
import {
  constants,
  copyFileSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  CleanPage,
  LINES_A_PAGE,
  MAX_LINES,
  NAME_LENGTH,
} from "@devbox/machine/storage.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Effect, Result, Schema } from "effect";

import {
  cutTo,
  freedBy,
  linesAsked,
  lossOf,
  pageOf,
} from "../src/clean/list.ts";
import type { List } from "../src/clean/list.ts";
import { listOf } from "../src/clean/look.ts";
import type { Candidate } from "../src/clean/sort.ts";
import { measure } from "../src/clean/walk.ts";
import type { Measured } from "../src/clean/walk.ts";
import { canLook } from "./support/clean.ts";

const AT = "2026-12-29T09:00:00.000Z";

const candidateOf = (name: string, kind: Candidate["kind"] = "worktrees") =>
  ({
    kind,
    name,
    repo: name,
    merged: "squashed",
    pull: 1234,
    thread: name,
    item: { dirs: [`/srv/${name}`], how: "whole" },
    target: { dir: `/srv/${name}`, is: "cache" },
  }) satisfies Candidate;

const measuredAs = (
  alone: readonly number[],
  shared: Measured["shared"] = []
) => ({
  shared,
  items: alone.map((bytes) => ({ alone: bytes, trouble: null })),
  partial: false,
});

const listWith = (count: number, name = "tree") =>
  listOf(
    Array.from({ length: count }, (_, i) => candidateOf(`${name}${i}`)),
    measuredAs(Array.from({ length: count }, (_, i) => count - i)),
    AT
  );

describe("a list", () => {
  test("has the kinds in their order, and the largest first in each", () => {
    const { lines } = listOf(
      [
        candidateOf("npm", "npm"),
        candidateOf("small"),
        candidateOf("large"),
        candidateOf("bun", "bun"),
      ],
      measuredAs([900, 10, 20, 5]),
      AT
    );

    expect(lines.map(({ line, name }) => [line, name])).toEqual([
      [1, "large"],
      [2, "small"],
      [3, "bun"],
      [4, "npm"],
    ]);
  });

  test("leaves out what takes nothing, and what the reading found trouble in", () => {
    const { lines } = listOf(
      [candidateOf("empty"), candidateOf("mounted"), candidateOf("full")],
      {
        partial: false,
        shared: [],
        items: [
          { alone: 0, trouble: null },
          { alone: 9, trouble: "mounted" },
          { alone: 9, trouble: null },
        ],
      },
      AT
    );

    expect(lines.map(({ name }) => name)).toEqual(["full"]);
  });

  test("says what the whole loses without a line, also when two share a file", () => {
    const list = listOf(
      [candidateOf("a"), candidateOf("b"), candidateOf("c")],
      measuredAs([10, 20, 30], [{ bytes: 5, owners: [0, 1] }]),
      AT
    );

    const by = Object.fromEntries(
      list.lines.map(({ back, name }) => [name, back])
    );

    expect(by).toEqual({ a: 15, b: 25, c: 30 });
    expect(freedBy(list, list.lines)).toBe(65);
    expect(
      lossOf(
        list,
        list.lines.filter(({ name }) => name !== "c")
      )
    ).toBe(35);
  });

  test("holds no more lines than it may: the smallest worktrees wait", () => {
    const names = Array.from(
      { length: MAX_LINES + 100 },
      (_, i) => `tree-${i}`
    );

    const list = listOf(
      [...names.map((name) => candidateOf(name)), candidateOf("npm", "npm")],
      measuredAs([...names.map((_, i) => i + 1), 1]),
      AT
    );

    expect(list.lines).toHaveLength(MAX_LINES);
    expect(list.lines.at(-1)?.kind).toBe("npm");
    expect(list.lines.at(-2)?.name).toBe("tree-101");
    expect(list.partial).toBe(true);
  });
});

const pagesOf = (list: List) => {
  const pages = [pageOf(list, 1)];

  for (let next = pages[0]?.next ?? null; next !== null;) {
    const page = pageOf(list, next);
    pages.push(page);
    ({ next } = page);
  }

  return pages;
};

const REQUEST_FITS = 4096;

describe("a page of a list", () => {
  test.each([
    ["short names", "a", LINES_A_PAGE],
    ["names of 200 letters", "x".repeat(200), 0],
    ["names of 200 letters of three bytes", "ก".repeat(200), 0],
    ["names of 200 faces of 25 bytes", "👨‍👩‍👧‍👦".repeat(200), 0],
    ["names of quotes", '"'.repeat(200), 0],
  ])(
    "fits in an answer with %s, and the pages hold every line",
    (_, name, least) => {
      const list = listWith(MAX_LINES, name);
      const pages = pagesOf(list);
      const lines = pages.flatMap((page) => page.lines);

      const sizes = pages.map((page) =>
        Buffer.byteLength(
          JSON.stringify({
            body: JSON.stringify(page),
            id: "x".repeat(200),
            status: 200,
          })
        )
      );

      expect(Math.max(...sizes)).toBeLessThanOrEqual(MAX_FRAME_BYTES);
      expect(pages[0]?.lines.length).toBeGreaterThanOrEqual(Math.max(least, 1));
      expect(lines.map(({ line }) => line)).toEqual(
        list.lines.map(({ line }) => line)
      );
      expect(JSON.stringify(pages)).not.toContain("/srv/");
      expect(Schema.is(Schema.Array(CleanPage))(pages)).toBe(true);
    }
  );

  test("is empty past the end", () => {
    expect(pageOf(listWith(3), 4)).toMatchObject({
      lines: [],
      next: null,
      total: 3,
    });
  });
});

describe("a request to clear", () => {
  const list = listWith(MAX_LINES);
  const every = list.lines.map(({ line }) => line).join(",");

  test("holds every line of the longest list", () => {
    expect(
      JSON.stringify({ act: "clear", lines: every, list: list.list }).length
    ).toBeLessThan(REQUEST_FITS);
    const asked = linesAsked(list, { lines: every, list: list.list });
    expect(Result.getOrThrow(asked)).toHaveLength(MAX_LINES);
  });

  test("names the newest list, however old that is, and no other", () => {
    const newer = listWith(MAX_LINES);
    const asked = { lines: "1", list: list.list };

    expect(Result.isSuccess(linesAsked(list, asked))).toBe(true);
    expect(linesAsked(newer, asked)).toEqual(Result.fail("old"));
  });
});

describe("a name another program gave", () => {
  test.each([
    ["is kept when it is short", "feat/one", "feat/one"],
    ["cannot move the cursor", "a\u001B[2Jb\rc", "a?[2Jb?c"],
    ["cannot turn the text around", "a\u202Eb", "a?b"],
    ["is cut", "x".repeat(NAME_LENGTH + 1), `${"x".repeat(NAME_LENGTH - 1)}…`],
  ])("%s", (_, name, shown) => {
    expect(cutTo(name)).toBe(shown);
  });
});

const makeRandom = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 48_271) % 2_147_483_647;

    return state / 2_147_483_647;
  };
};

const ITEMS = 6;

const FILES = 250;

const cloned = (from: string, to: string) => {
  try {
    copyFileSync(from, to, constants.COPYFILE_FICLONE_FORCE);

    return true;
  } catch {
    return false;
  }
};

interface File {
  readonly blocks: number;
  readonly places: { readonly item: number; readonly file: string }[];
}

const makeFiles = (root: string, random: () => number) => {
  const sizes: number[] = [];
  const files: File[] = [];
  const upTo = (count: number) => Math.floor(random() * count);

  for (let item = -1; item < ITEMS; item += 1) {
    mkdirSync(path.join(root, String(item)), { recursive: true });
  }

  for (let i = 0; i < FILES; i += 1) {
    const item = upTo(ITEMS + 1) - 1;
    const file = path.join(root, String(item), `f${i}`);
    const way = random();
    const known = files[upTo(files.length)];
    const from = known?.places[0]?.file ?? "";

    if (known !== undefined && way < 0.45) {
      linkSync(from, file);
      known.places.push({ file, item });
    } else if (known !== undefined && way < 0.6 && cloned(from, file)) {
      files.push({ blocks: known.blocks, places: [{ file, item }] });
    } else {
      const size = 4096 * (1 + upTo(40));
      writeFileSync(file, Buffer.alloc(size, (i % 251) + 1));
      files.push({ blocks: sizes.push(size) - 1, places: [{ file, item }] });
    }
  }

  return (going: ReadonlySet<number>) => {
    const staying = new Set(
      files.flatMap(({ blocks, places }) =>
        places.every(({ item }) => going.has(item)) ? [] : [blocks]
      )
    );

    const folders = [...going].reduce(
      (sum, item) =>
        sum + lstatSync(path.join(root, String(item))).blocks * 512,
      0
    );

    return sizes.reduce(
      (sum, size, blocks) => sum + (staying.has(blocks) ? 0 : size),
      folders
    );
  };
};

describe.skipIf(!canLook)("what comes back", () => {
  const MANY = 8 * 1024 ** 3;

  test.each([
    ["with memory to spare", MANY, 3],
    ["with memory to spare", MANY, 11],
    ["with little memory", 0, 5],
  ])(
    "%s, is never above the truth, for any choice of lines (%d bytes free, seed %d)",
    async (_, memory, seed) => {
      const random = makeRandom(seed);
      const root = mkdtempSync(path.join(tmpdir(), "devbox-bound-"));
      const truth = makeFiles(root, random);

      const measured = await Effect.runPromise(
        measure(
          Array.from({ length: ITEMS }, (_unused, item) => ({
            dirs: [path.join(root, String(item))],
            how: "whole",
          })),
          { memory, uid: process.getuid?.() ?? 0 }
        )
      );

      const lines = measured.items.map(({ alone }, line) => ({ alone, line }));
      const goes = { shared: measured.shared, lines: [] };

      const choices = Array.from({ length: 60 }, () =>
        lines.filter(() => random() < 0.7)
      );

      const over = [lines, ...choices].map(
        (chosen) =>
          freedBy(goes, chosen) - truth(new Set(chosen.map(({ line }) => line)))
      );

      expect(Math.max(...over)).toBeLessThanOrEqual(0);
      expect(freedBy(goes, lines)).toBeGreaterThan(0);
      expect(measured.shared.length > 0).toBe(memory > 0);
    }
  );
});
