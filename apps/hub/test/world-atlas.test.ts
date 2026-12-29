import { expect, test } from "bun:test";

import { createAtlas } from "@/world/town/atlas";
import type { Print } from "@/world/town/atlas";

import { graphicsCard } from "./support/graphics-card";

graphicsCard();

const SIZE = 2048;

const isOver = (one: Print, other: Print) =>
  one.u0 < other.u1 &&
  other.u0 < one.u1 &&
  one.v0 < other.v1 &&
  other.v0 < one.v1;

const signed = (count: number) => {
  const atlas = createAtlas("serif");

  atlas.mark("t3");
  atlas.keep();

  return atlas.fitting(() =>
    Array.from({ length: count }, (_, at) =>
      atlas.card("machine", `edge-${at + 1}`, {
        back: "#fff",
        high: 140,
        ink: "#000",
        wide: 620,
      })
    )
  );
};

test.each([1, 12, 40, 200])(
  "each of %d signs has a place of its own that is large enough to read",
  (count) => {
    const prints = signed(count);

    const lost = prints.filter(
      (print, at) =>
        (print.v1 - print.v0) * SIZE < 20 ||
        print.v0 < 0 ||
        prints.slice(0, at).some((other) => isOver(print, other))
    );

    expect(prints).toHaveLength(count);
    expect(lost).toEqual([]);
  }
);
