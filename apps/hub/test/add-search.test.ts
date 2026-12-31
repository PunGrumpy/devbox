import { expect, test } from "bun:test";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { add } from "./search/add";

test.each(seedsFrom(12))(
  "Add offers only what is missing, and sends exactly what shows as picked, with seed %i",
  async (seed) => {
    expect(await foundBy(add, [seed])).toEqual([]);
  }
);
