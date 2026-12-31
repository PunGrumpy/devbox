import { expect, test } from "bun:test";

import { WORDS as FACTORY } from "@/world/factory/words";
import { WORDS as HQ } from "@/world/hq/words";
import { WORDS as KITCHEN } from "@/world/kitchen/words";
import { WORDS as LAUNCH } from "@/world/launch/words";
import { WORDS as MARKET } from "@/world/market/words";

const ENGLISH = /^[\u0020-\u007E]+$/u;

test.each([
  ["Headquarters", Object.values(HQ)],
  ["Night market", Object.values(MARKET)],
  ["Factory line", Object.values(FACTORY)],
  ["Thai restaurant", Object.values(KITCHEN).flat()],
  ["Launch site", Object.values(LAUNCH)],
])("writes every sign of its own in English in %s", (_, words) => {
  expect(words.filter((word) => !ENGLISH.test(word))).toEqual([]);
});
