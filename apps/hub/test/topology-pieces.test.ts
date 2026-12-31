import { describe, expect, test } from "bun:test";

import { createHeap } from "@/lib/cheapest";
import { drawnLine } from "@/lib/topology-line";
import { nearestTo } from "@/lib/topology-near";
import { pxOf } from "@/lib/topology-room";
import {
  captionsOf,
  isClipped,
  troubleText,
  unseenText,
} from "@/lib/topology-said";
import { cutTo, fontsOf, guessed, linesOf } from "@/lib/topology-text";

import { seeded } from "../../../packages/cli/test/search/search";

const SEEDS = Array.from({ length: 60 }, (_, seed) => seed);

test("a heap gives back the cheapest first, in whatever order things came", () => {
  for (const seed of SEEDS) {
    const random = seeded(seed);
    const heap = createHeap();

    const costs = Array.from({ length: 1 + random.int(1500) }, () =>
      random.int(500)
    );

    for (const [value, cost] of costs.entries()) {
      heap.push(cost, value);
    }

    const out = costs.map(() => {
      const least = heap.least();

      return [least, costs[heap.pop()]];
    });

    expect(out.map(([least]) => least)).toEqual(
      costs.toSorted((a, b) => a - b)
    );
    expect(out.every(([least, cost]) => least === cost)).toBe(true);
    expect(heap.least()).toBe(Infinity);
  }
});

describe("a line", () => {
  test("has round corners and an open head that stops short of what it points at", () => {
    const { head, line } =
      drawnLine([
        [0, 0],
        [0, 50],
        [80, 50],
      ]) ?? {};

    expect(line).toBe("M0 1L0 42Q0 50 8 50L77 50");
    expect(head).toBe("M71 45.5L77 50L71 54.5");
  });

  test("keeps its head clear of a corner right before it", () => {
    const { line } =
      drawnLine([
        [0, 0],
        [0, 50],
        [12, 50],
      ]) ?? {};

    expect(line).toBe("M0 1L0 47Q0 50 3 50L9 50");
  });

  test("is none where it leads nowhere", () => {
    expect(drawnLine([[0, 0]])).toBeNull();
  });
});

const spot = (left: number, top: number) => ({
  left,
  top,
  height: 80,
  width: 80,
});

describe("the arrow keys", () => {
  const [here, right, below, far] = [
    spot(0, 0),
    spot(100, 10),
    spot(10, 100),
    spot(300, 0),
  ];

  const spots = [here, right, below, far];
  const to = (key: string, from = here) => nearestTo(key, from, spots);

  test("lead to the nearest that way", () => {
    expect(to("ArrowRight")).toBe(1);
    expect(to("ArrowDown")).toBe(2);
    expect(to("ArrowLeft", right)).toBe(0);
    expect(to("ArrowUp", below)).toBe(0);
  });

  test("lead nowhere where nothing stands that way, and for another key", () => {
    expect(to("ArrowLeft")).toBeNull();
    expect(to("Enter")).toBeNull();
  });
});

describe("the words of the map", () => {
  test("wait for the fonts of the page, and not for those of the computer", () => {
    const fonts = fontsOf({
      mono: '"Geist Mono", "Geist Mono Fallback"',
      sans: '"Geist", "Geist Fallback"',
    });

    expect(fonts).toContain('400 12px "Geist Mono"');
    expect(fonts).toContain('500 14px "Geist"');
    expect(fonts.join("")).not.toContain("Fallback");
  });

  test("break between words, after a hyphen, and between Thai words, and never inside one", () => {
    expect(linesOf("postgres-replica", 70, "name", guessed)).toEqual([
      "postgres-",
      "replica",
    ]);
    expect(linesOf("ฐานข้อมูลลูกค้า", 60, "name", guessed)).toEqual([
      "ฐานข้อมูล",
      "ลูกค้า",
    ]);
    expect(linesOf("observability", 20, "name", guessed)).toEqual([
      "observability",
    ]);
  });

  test("are cut to the room they have, with an ellipsis", () => {
    const cut = cutTo("shop.example.com", 60, "cap", guessed);

    expect(cut).toMatch(/^shop\.\w*…$/u);
    expect(guessed(cut, "cap")).toBeLessThanOrEqual(60);
    expect(cutTo("shop", 60, "cap", guessed)).toBe("shop");
  });

  test("say what is wrong before anything else, in the lines there are", () => {
    const tile = {
      caps: [{ face: "mono", isDomain: false, text: ":22" }],
      isCut: false,
      room: 1,
      width: 100,
    } as const;

    const captions = captionsOf(tile, ["Failed"], "failed");

    expect(captions).toEqual([{ face: "cap", text: "Failed", tone: "failed" }]);
    expect(captionsOf(tile, [], null)).toMatchObject([{ text: ":22" }]);
    expect(isClipped(tile, captions, guessed)).toBe(false);
    expect(isClipped({ ...tile, width: 10 }, captions, guessed)).toBe(true);
  });

  test("count the lines there is no room for", () => {
    expect(unseenText(0)).toBeNull();
    expect(unseenText(1)).toBe("Pick a thing to see 1 more line");
    expect(unseenText(3)).toBe("Pick a thing to see 3 more lines");
  });

  test("count the trouble in words of the map alone, since Needs a look counts otherwise", () => {
    expect(troubleText(1)).toBe("1 with trouble");
    expect(troubleText(44)).toBe("44 with trouble");
    expect(troubleText(1200)).toBe("1,200 with trouble");
  });
});

test("a size that the browser gives as a word is none", () => {
  expect([pxOf("16px"), pxOf("38.5px"), pxOf("auto"), pxOf("")]).toEqual([
    16, 38.5, 0, 0,
  ]);
});
