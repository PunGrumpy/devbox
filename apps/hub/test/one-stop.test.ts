import { describe, expect, test } from "bun:test";

import { stopAfter } from "@/lib/one-stop";
import type { Box } from "@/lib/one-stop";

const grid = (count: number, columns: number) =>
  Array.from({ length: count }, (_, at) => {
    const top = Math.floor(at / columns) * 40;

    return { bottom: top + 36, left: (at % columns) * 200, top } satisfies Box;
  });

const to = (key: string, at: number, boxes = grid(7, 3)) =>
  stopAfter(key, boxes, at);

describe("a list that is one stop for Tab", () => {
  test.each([
    ["ArrowRight", 0, 1],
    ["ArrowRight", 2, 3],
    ["ArrowRight", 6, 6],
    ["ArrowLeft", 3, 2],
    ["ArrowLeft", 0, 0],
    ["ArrowDown", 1, 4],
    ["ArrowDown", 4, 6],
    ["ArrowDown", 6, 6],
    ["ArrowUp", 5, 2],
    ["ArrowUp", 1, 1],
    ["Home", 5, 0],
    ["End", 1, 6],
    ["a", 1, null],
    ["Tab", 1, null],
    ["ArrowDown", 9, null],
  ])("%s from %d goes to %p of 7 in three columns", (key, at, next) => {
    expect(to(key, at)).toBe(next);
  });

  test("goes one down and one up again on a phone, where there is one column", () => {
    const column = grid(5, 1);

    for (let at = 0; at < 4; at += 1) {
      expect(to("ArrowDown", at, column)).toBe(at + 1);
      expect(to("ArrowUp", at + 1, column)).toBe(at);
    }
  });

  test("keeps to its column over a title between two groups, whatever the height of a row", () => {
    const boxes = [
      { bottom: 36, left: 0, top: 0 },
      { bottom: 60, left: 200, top: 0 },
      { bottom: 200, left: 0, top: 140 },
      { bottom: 176, left: 200, top: 140 },
    ];

    expect(to("ArrowDown", 1, boxes)).toBe(3);
    expect(to("ArrowUp", 2, boxes)).toBe(0);
  });
});
