import { afterAll, afterEach, beforeEach, expect, jest, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { loadFonts } from "@/world/town/fonts";

import { settle } from "./support/step";

GlobalRegistrator.register({ url: "https://hub.example/" });

const LONGEST_MS = 3000;
const here = new Map<string, () => void>();
const written = new Set<unknown>();

class SlowFont {
  readonly family: string;

  constructor(family: string) {
    this.family = family;
  }

  async load() {
    const coming = Promise.withResolvers<null>();

    here.set(this.family, () => {
      coming.resolve(null);
    });
    await coming.promise;

    return this;
  }
}

Object.defineProperty(globalThis, "FontFace", {
  configurable: true,
  value: SlowFont,
});

Object.defineProperty(document, "fonts", {
  configurable: true,
  value: written,
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "FontFace");
  await GlobalRegistrator.unregister();
});

const fileOf = (family: string) =>
  [family, new URL(`https://hub.example/${family}.woff2`)] as const;

const ask = (own: readonly string[], text = "Night market") => {
  const state = { isOpen: false };

  const opens = async () => {
    await loadFonts({ own: own.map(fileOf), thai: [fileOf("Thai")] }, [text]);
    state.isOpen = true;
  };

  return { opened: opens(), state };
};

test("a font that hangs holds a world back for three seconds and no longer, and is used once it comes", async () => {
  const { opened, state } = ask(["Hangs"]);

  jest.advanceTimersByTime(LONGEST_MS - 1);
  await settle(3);
  expect(state.isOpen).toBe(false);
  jest.advanceTimersByTime(1);
  await opened;
  expect(written.size).toBe(0);

  await ask(["Hangs"]).opened;

  here.get("Hangs")?.();
  await settle(3);
  expect([...written]).toEqual([expect.objectContaining({ family: "Hangs" })]);
});

test("a world opens as soon as the last of its fonts is there", async () => {
  const { opened, state } = ask(["One", "Two"], "ตลาดกลางคืน");

  expect([...here.keys()].slice(-3)).toEqual(["One", "Two", "Thai"]);
  here.get("One")?.();
  here.get("Thai")?.();
  await settle(3);
  expect(state.isOpen).toBe(false);
  here.get("Two")?.();
  await opened;
  expect(jest.getTimerCount()).toBe(0);
});
