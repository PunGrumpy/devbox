import { expect, test } from "bun:test";

import { SAYS, WORDS as BOXES } from "@/world/boxes/words";
import { WORDS as HQ } from "@/world/hq/words";
import { WORDS as MARKET } from "@/world/market/words";

const ENGLISH = /^[\u0020-\u007E]+$/u;

test.each([
  ["Headquarters", Object.values(HQ)],
  ["Night market", Object.values(MARKET)],
  ["Box works", [...Object.values(BOXES), ...SAYS]],
])("writes every sign of its own in English in %s", (_, words) => {
  expect(words.filter((word) => !ENGLISH.test(word))).toEqual([]);
});
