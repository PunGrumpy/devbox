import { describe, expect, test } from "bun:test";

import {
  createLook,
  isNight,
  presetOf,
  PRESETS,
  readLook,
} from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";

const [{ look: MARKET }, { look: PLAN }] = PRESETS;

const OWN: FactoryLook = {
  light: "night",
  of: {
    market: {
      cast: { "edge-1\nthread\n1": "coconut" },
      paint: { "edge-1": "teal" },
      pet: "cat",
      sign: "ตลาดของเรา",
      tone: "rain",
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
  test("is the night market for a new person, and for one whose look cannot be read", () => {
    for (const text of [null, "", "{", "[]", "null", "7", '"market"']) {
      expect(readLook(text)).toEqual(MARKET);
    }
  });

  test("comes back as it was kept", () => {
    expect(readLook(JSON.stringify(OWN))).toEqual(OWN);
    expect(readLook(JSON.stringify(PLAN))).toEqual(PLAN);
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
          tone: "rain",
        },
      },
    });
    expect(readLook(JSON.stringify({ ...OWN, world: "orbit" })).world).toBe(
      "market"
    );
  });

  test("is still a preset until something in it is the person's own", () => {
    expect(PRESETS.map(({ look }) => presetOf(look))).toEqual([
      "night-market",
      "plan",
    ]);
    expect(presetOf({ ...PLAN, light: "night" })).toBeNull();
    expect(presetOf(OWN)).toBeNull();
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

    expect(store.get()).toEqual(MARKET);
    store.choose(PLAN);
    expect(store.get()).toEqual(PLAN);
    expect(store.get()).toBe(store.get());
    expect(createLook(() => storage, "look").get()).toEqual(PLAN);
    leave();
    store.choose(MARKET);
    expect(told).toBe(1);
  });

  test("holds for this visit where the browser keeps nothing", () => {
    const store = createLook(() => {
      throw new Error("no storage here");
    }, "look");

    expect(store.get()).toEqual(MARKET);
    store.choose(PLAN);
    expect(store.get()).toEqual(PLAN);
  });
});
