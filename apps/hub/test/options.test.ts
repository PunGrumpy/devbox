import { expect, test } from "bun:test";

import { itemsOf } from "@/lib/options";

test("a list is searched by a name, the machine beside it and how it stands", () => {
  expect(
    itemsOf([
      { label: "shop", note: "edge-9", said: "offline", value: "edge-9/shop" },
      { label: "api", note: null, value: "edge-7/api" },
    ])
  ).toEqual([
    { keywords: ["edge-9", "offline"], label: "shop", value: "edge-9/shop" },
    { keywords: [], label: "api", value: "edge-7/api" },
  ]);
});
