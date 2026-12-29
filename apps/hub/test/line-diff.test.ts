import { describe, expect, test } from "bun:test";

import { countsOf, diffRows, hunksOf, linesOf } from "@/lib/line-diff";
import type { DiffRow } from "@/lib/line-diff";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";

const SEEDS = Array.from({ length: 300 }, (_, seed) => [seed]);

const fileOf = (random: Random) =>
  Array.from({ length: random.int(14) }, () =>
    random.pick(["a", "b", "c", ""])
  ).join("\n");

const side = (rows: readonly DiffRow[], sign: "+" | "-") =>
  rows.flatMap((row) =>
    row.sign === " " || row.sign === sign ? [row.text] : []
  );

const commonest = (a: readonly string[], b: readonly string[]) => {
  let before = b.map(() => 0);

  for (const line of a) {
    const row: number[] = [];

    for (const [at, other] of b.entries()) {
      row.push(
        line === other
          ? (before[at - 1] ?? 0) + 1
          : Math.max(before[at] ?? 0, row.at(-1) ?? 0)
      );
    }

    before = row;
  }

  return before.at(-1) ?? 0;
};

const LOCK = Array.from({ length: 2350 }, (_, i) => `"plugin-${i}": "x"`);

describe("what changes between two files", () => {
  test.each(SEEDS)(
    "gives back both, and is as short as it gets: seed %d",
    (seed) => {
      const random = seeded(seed);
      const [was, now] = [fileOf(random), fileOf(random)];
      const rows = diffRows(was, now);
      const [a, b] = [linesOf(was), linesOf(now)];
      const same = rows.filter(({ sign }) => sign === " ");

      expect(side(rows, "-")).toEqual(a);
      expect(side(rows, "+")).toEqual(b);
      expect(same).toHaveLength(commonest(a, b));

      expect(rows.flatMap(({ was: n }) => (n === null ? [] : [n]))).toEqual(
        a.map((_, i) => i + 1)
      );
      expect(rows.flatMap(({ now: n }) => (n === null ? [] : [n]))).toEqual(
        b.map((_, i) => i + 1)
      );
    }
  );

  test.each(SEEDS)("shows each line that changed once: seed %d", (seed) => {
    const random = seeded(seed);
    const rows = diffRows(fileOf(random), fileOf(random));
    const hunks = hunksOf(rows);
    const shown = hunks.flatMap((hunk) => hunk.rows);
    const skipped = hunks.reduce((sum, hunk) => sum + hunk.skipped, 0);
    const last = rows.findLastIndex(({ sign }) => sign !== " ");

    expect(new Set(shown).size).toBe(shown.length);
    expect(shown.filter(({ sign }) => sign !== " ")).toEqual(
      rows.filter(({ sign }) => sign !== " ")
    );
    expect(shown.length + skipped).toBe(
      last === -1 ? 0 : Math.min(last + 3, rows.length)
    );
  });

  test("finds a change at each end of a long file", () => {
    const next = LOCK.with(3, "new").toSpliced(2300, 1);
    const rows = diffRows(LOCK.join("\n"), next.join("\n"));

    expect(countsOf(rows)).toEqual({ added: 1, removed: 2 });
    expect(hunksOf(rows).map(({ skipped }) => skipped)).toEqual([1, 2292]);
  });

  test("calls two files that share next to nothing one gone and one new", () => {
    const rows = diffRows(
      LOCK.join("\n"),
      LOCK.map((line, i) => (i % 50 === 0 ? line : `${line},`)).join("\n")
    );

    expect(countsOf(rows)).toEqual({ added: 2349, removed: 2349 });
  });
});
