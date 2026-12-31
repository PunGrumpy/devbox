import { describe, expect, test } from "bun:test";

import {
  baseOf,
  choicesOf,
  createLook,
  cutSign,
  isNight,
  OWN_CHOICES,
  presetOf,
  PRESETS,
  readLook,
  withChoices,
} from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";

import { lookOf } from "./support/looks";

const HEADQUARTERS = lookOf("headquarters");
const MARKET = lookOf("night-market");

const OWN: FactoryLook = {
  light: "night",
  of: {
    market: {
      cast: { "edge-1\nthread\n1": "coconut" },
      paint: { "edge-1": "teal" },
      pet: "cat",
      sign: "ตลาดของเรา",
    },
  },
  pace: "calm",
  v: 1,
  world: "market",
};

const storing = (first: string | null = null) => {
  let text = first;

  return {
    getItem: () => text,
    setItem: (_key: string, next: string) => {
      text = next;
    },
  };
};

describe("how the Factory is drawn", () => {
  test("is the headquarters for a new person, and for one whose look cannot be read", () => {
    for (const text of [null, "", "{", "{}", "[]", "null", "7", '"market"']) {
      expect(readLook(text)).toEqual(HEADQUARTERS);
    }
  });

  test("comes back as it was kept, also when that is the look that used to come first", () => {
    for (const look of [OWN, MARKET]) {
      expect(readLook(JSON.stringify(look))).toEqual(look);
    }
  });

  test.each(["plan", "boxes"])(
    "is the headquarters for a person who had the world %j, which is gone",
    (world) => {
      const before = {
        light: "page",
        of: { [world]: { ...OWN_CHOICES, sign: "ours" } },
        pace: "lively",
        v: 1,
        world,
      };

      expect(readLook(JSON.stringify(before))).toEqual(HEADQUARTERS);
      expect(presetOf(readLook(JSON.stringify(before)))).toBe("headquarters");
    }
  );

  test("is the night market for a person who had it with neon, with all else they chose", () => {
    const { market } = OWN.of;
    const neon = { ...OWN, of: { market: { ...market, tone: "neon" } } };

    expect(readLook(JSON.stringify(neon))).toEqual(OWN);
  });

  test("falls back one field at a time, so a newer look never breaks an older page", () => {
    const { market } = OWN.of;

    const newer = {
      ...OWN,
      light: "moon",
      of: { market: { ...market, paint: 7, sign: "x".repeat(40) }, orbit: {} },
      v: 2,
    };

    expect(readLook(JSON.stringify(newer))).toEqual({
      ...OWN,
      light: "page",
      of: {
        market: {
          cast: { "edge-1\nthread\n1": "coconut" },
          paint: {},
          pet: "cat",
          sign: null,
        },
      },
    });
    expect(readLook(JSON.stringify({ ...OWN, world: "orbit" })).world).toBe(
      "hq"
    );
  });

  test("is still a preset until something in it is the person's own", () => {
    expect(PRESETS.map(({ look }) => presetOf(look))).toEqual([
      "headquarters",
      "night-market",
      "factory-line",
      "thai-restaurant",
      "launch-site",
    ]);
    expect(presetOf({ ...MARKET, light: "night" })).toBeNull();
    expect(presetOf(OWN)).toBeNull();
  });

  test("is a preset again once all that was chosen is taken back by hand", () => {
    for (const { id, look } of PRESETS) {
      const { sign } = choicesOf(look);
      const own = withChoices(look, { sign: "ours" });

      expect(presetOf(own)).toBeNull();
      expect(presetOf(withChoices(own, { sign }))).toBe(id);
    }
  });

  test("goes back to the preset it was made from, whatever was chosen in it", () => {
    for (const { id, look } of PRESETS) {
      const own = withChoices(look, {
        paint: { "edge-1": "teal" },
        pet: "cat",
      });

      expect(baseOf({ ...own, light: "day", pace: "calm" }).id).toBe(id);
    }

    expect(baseOf(OWN).id).toBe("night-market");
  });

  test("goes by the page, by the clock, or stays day or night", () => {
    expect(isNight("page", true, 12)).toBe(true);
    expect(isNight("page", false, 23)).toBe(false);
    expect([5, 6, 17, 18].map((hour) => isNight("clock", false, hour))).toEqual(
      [true, false, false, true]
    );
    expect(isNight("day", true, 23)).toBe(false);
    expect(isNight("night", false, 12)).toBe(true);
  });

  test("is kept in the browser, and tells who follows it", () => {
    const storage = storing();
    const store = createLook(() => storage, "look");
    let told = 0;

    const leave = store.subscribe(() => {
      told += 1;
    });

    expect(store.get()).toEqual(HEADQUARTERS);
    store.choose(MARKET);
    expect(store.get()).toEqual(MARKET);
    expect(store.get()).toBe(store.get());
    expect(createLook(() => storage, "look").get()).toEqual(MARKET);
    leave();
    store.choose(OWN);
    expect(told).toBe(1);
  });

  test("holds for this visit where the browser keeps nothing", () => {
    const store = createLook(() => {
      throw new Error("no storage here");
    }, "look");

    expect(store.get()).toEqual(HEADQUARTERS);
    store.choose(MARKET);
    expect(store.get()).toEqual(MARKET);
  });

  test("puts on what a person points at, and keeps only what they pick", () => {
    const storage = storing();
    const store = createLook(() => storage, "look");

    store.preview(OWN);
    expect(store.get()).toEqual(OWN);
    expect(store.kept()).toEqual(HEADQUARTERS);
    expect(createLook(() => storage, "look").get()).toEqual(HEADQUARTERS);
    store.preview(null);
    expect(store.get()).toEqual(HEADQUARTERS);
    store.preview(OWN);
    store.choose(MARKET);
    expect(store.get()).toEqual(MARKET);
  });

  test("goes back one change at a time, and a word on the sign is one change", () => {
    const storage = storing();
    const store = createLook(() => storage, "look");

    expect(store.canUndo()).toBe(false);
    store.choose(MARKET);
    store.choose(MARKET);

    for (const sign of ["o", "ou", "our"]) {
      store.choose(withChoices(store.get(), { sign }), "sign");
    }

    store.choose({ ...store.get(), pace: "calm" });
    store.undo();
    expect(choicesOf(store.get()).sign).toBe("our");
    store.undo();
    expect(store.get()).toEqual(MARKET);
    store.undo();
    expect(store.get()).toEqual(HEADQUARTERS);
    expect(store.canUndo()).toBe(false);
    store.undo();
    expect(store.get()).toEqual(HEADQUARTERS);
  });
});

describe("the sign a person writes", () => {
  test.each([
    ["ours", "ours"],
    ["a".repeat(30), "a".repeat(24)],
    ["ที่".repeat(30), "ที่".repeat(24)],
    ["👩‍🚀".repeat(30), "👩‍🚀".repeat(24)],
    [" two\n\nlines\t", " two lines "],
    [`a${"\u0301".repeat(400)}`, ""],
  ])("keeps %j as %j, and comes back so", (text, cut) => {
    const own = withChoices(MARKET, { sign: cutSign(text) });

    expect(cutSign(text)).toBe(cut);
    expect(cutSign(cut)).toBe(cut);
    expect(choicesOf(readLook(JSON.stringify(own))).sign).toBe(cut || null);
  });

  test("is no sign where nothing can be seen of it", () => {
    const own = withChoices(MARKET, { sign: "  " });

    expect(choicesOf(readLook(JSON.stringify(own))).sign).toBeNull();
  });
});
