import { describe, expect, test } from "bun:test";

import { coloursFor } from "@/world/colours";

const COLOURS = [
  "blue",
  "sky",
  "green",
  "lime",
  "yellow",
  "orange",
  "brown",
  "violet",
] as const;

const FEW = ["blue", "green", "orange"] as const;

const fleet = (seed: number, count: number) =>
  Array.from({ length: count }, (_, at) =>
    seed % 2 === 0 ? `edge-${seed}-${at + 1}` : `${"xyz"[at % 3]}${seed + at}`
  );

const FLEETS = Array.from({ length: 300 }, (_, seed) =>
  fleet(seed, 2 + (seed % 11))
);

const without = (names: readonly string[], gone: number) =>
  names.filter((_, at) => at !== gone);

describe("the colour of a machine", () => {
  test.each([
    [3, COLOURS],
    [1, FEW],
  ])("is never that of the %d after it in the list", (count, of) => {
    for (const names of FLEETS) {
      const colours = coloursFor(names, of, {});

      for (const [at, name] of names.entries()) {
        const near = names.slice(at + 1, at + 1 + count);

        expect(near.map((each) => colours.get(each))).not.toContain(
          colours.get(name)
        );
      }
    }
  });

  test("stays when another machine is forgotten, but for the few that made way for one", () => {
    let kept = 0;
    let all = 0;

    for (const [seed, names] of FLEETS.entries()) {
      const before = coloursFor(names, COLOURS, {});
      const rest = without(names, seed % names.length);
      const after = coloursFor(rest, COLOURS, {});

      all += rest.length;
      kept += rest.filter(
        (name) => before.get(name) === after.get(name)
      ).length;
    }

    expect(kept / all).toBeGreaterThan(0.85);
  });

  test("is the one a person picked, which changes no other, and one it does not know is no pick", () => {
    const names = fleet(4, 9);
    const own = coloursFor(names, COLOURS, {});
    const [first = "", second = ""] = names;
    const picked = own.get(second) ?? "blue";

    const paint = { [first]: picked, [second]: "plaid", gone: "blue" };

    expect(coloursFor(names, COLOURS, paint)).toEqual(own.set(first, picked));
  });
});
