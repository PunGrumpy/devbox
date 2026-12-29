import { describe, expect, test } from "bun:test";

import { inSlices } from "@/lib/slices";

import { puttingOff } from "./support/put-off";

const LONG_MS = 12;

const counting = function* counting(to: number, seen: number[]) {
  for (let at = 1; at <= to; at += 1) {
    const until = performance.now() + LONG_MS;

    while (performance.now() < until) {
      seen[at - 1] = at;
    }

    yield;
  }

  return `counted to ${to}`;
};

describe("work in slices", () => {
  test("is done at once where the browser cannot put a task off", () => {
    const made: [string, boolean][] = [];

    inSlices(counting(3, []), (...all) => {
      made.push(all);
    });

    expect(made).toEqual([["counted to 3", true]]);
  });

  test("leaves room for a person between two slices", () => {
    const off = puttingOff();
    const made: [string, boolean][] = [];
    const seen: number[] = [];

    inSlices(counting(3, seen), (...all) => {
      made.push(all);
    });

    expect(seen).toEqual([1]);
    off.once();
    expect(seen).toEqual([1, 2]);
    expect(made).toEqual([]);
    off.once();
    off.once();
    expect(made).toEqual([["counted to 3", false]]);
    expect(off.left()).toBe(0);
    off.stop();
  });

  test("ends where it is stopped, and says nothing", () => {
    const off = puttingOff();
    const made: string[] = [];
    const seen: number[] = [];

    const stop = inSlices(counting(3, seen), (each) => {
      made.push(each);
    });

    stop();
    off.once();
    expect(off.left()).toBe(0);
    expect({ made, seen }).toEqual({ made: [], seen: [1] });
    off.stop();
  });
});
