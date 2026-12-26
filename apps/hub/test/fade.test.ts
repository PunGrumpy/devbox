import { describe, expect, test } from "bun:test";

import { fadesAcross, fadesDown } from "@/lib/fade";

const scroller = (scrollTop: number, scrollHeight = 948) => ({
  clientHeight: 320,
  scrollHeight,
  scrollTop,
});

const table = (scrollLeft: number) => ({
  scrollLeft,
  clientWidth: 390,
  scrollWidth: 760,
});

describe("the fades of a scroller", () => {
  test("at the top only the bottom fades, and at the bottom only the top", () => {
    expect(fadesDown(scroller(0))).toEqual({ end: "2.5rem", start: "0rem" });
    expect(fadesDown(scroller(628))).toEqual({ end: "0rem", start: "2.5rem" });
  });

  test("in the middle both edges fade, and a fade grows as more is hidden behind it", () => {
    expect(fadesDown(scroller(300))).toEqual({
      end: "2.5rem",
      start: "2.5rem",
    });
    expect(fadesDown(scroller(24))).toEqual({
      end: "2.5rem",
      start: "1.25rem",
    });
  });

  test("lines that all fit fade at neither edge", () => {
    expect(fadesDown(scroller(0, 320))).toEqual({ end: "0rem", start: "0rem" });
    expect(fadesDown(scroller(0, 126))).toEqual({ end: "0rem", start: "0rem" });
  });

  test("sideways, only the side with more to see fades", () => {
    expect(fadesAcross(table(0))).toEqual({ end: "2.5rem", start: "0rem" });
    expect(fadesAcross(table(370))).toEqual({ end: "0rem", start: "2.5rem" });
  });
});
