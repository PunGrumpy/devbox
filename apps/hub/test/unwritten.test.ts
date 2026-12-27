import { expect, test } from "bun:test";

import { createUnwrittenStore } from "@/lib/unwritten";

const SHOP = {
  listed: false,
  machine: "edge-7",
  name: "shop",
  secrets: ["DATABASE_URL"],
  why: "No.",
};

test("keeps what each project last went without, until it is dropped", () => {
  const store = createUnwrittenStore();
  let told = 0;

  const leave = store.subscribe(() => {
    told += 1;
  });

  store.add(SHOP);
  store.add({ ...SHOP, name: "blog" });
  store.add({ ...SHOP, secrets: ["API_KEY"] });

  expect(store.getState().map(({ name, secrets }) => [name, secrets])).toEqual([
    ["blog", ["DATABASE_URL"]],
    ["shop", ["API_KEY"]],
  ]);

  store.drop({ machine: "edge-7", name: "shop" });
  leave();
  store.drop({ machine: "edge-7", name: "blog" });

  expect(store.getState()).toEqual([]);
  expect(told).toBe(4);
});

test("drops what it said of a project that the machine had and has no more", () => {
  const store = createUnwrittenStore();

  store.add(SHOP);
  store.see([]);

  expect(store.getState()).toEqual([SHOP]);

  store.see([{ machine: "edge-7", name: "shop" }]);

  expect(store.getState()).toEqual([{ ...SHOP, listed: true }]);

  store.see([{ machine: "edge-8", name: "shop" }]);

  expect(store.getState()).toEqual([]);
});
