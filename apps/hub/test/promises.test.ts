import { describe, expect, test } from "bun:test";

import { tryOut } from "../../../packages/cli/test/search/search";
import type { Search } from "../../../packages/cli/test/search/search";
import { addMachine } from "./search/add-machine";
import { command } from "./search/command";
import { log } from "./search/log";
import { setup } from "./search/setup";
import { store } from "./search/store";
import { views } from "./search/views";

const foundBy = async <Step>(
  search: Search<Step>,
  seeds: readonly number[]
) => {
  const found = await Promise.all(
    seeds.map(async (seed) => await tryOut(search, seed))
  );

  return found.filter((each) => each !== null);
};

const seedsFrom = (count: number) =>
  Array.from({ length: count }, (_, i) => i + 1);

describe("whatever order things happen in", () => {
  test("Add a machine shows a command whose code works for the name typed, and always has a way on", async () => {
    expect(await foundBy(addMachine, [1, 5, 7, 15, 1751])).toEqual([]);
  });

  test("the page never goes back to an older answer, and answers the next refresh", async () => {
    expect(await foundBy(store, [...seedsFrom(30), 196, 6430])).toEqual([]);
  });

  test("Setup keeps what the person ticked and lets go of each run it sent", async () => {
    expect(await foundBy(setup, seedsFrom(30))).toEqual([]);
  });

  test("a run's log shows each line once, in order", async () => {
    expect(await foundBy(log, seedsFrom(30))).toEqual([]);
  });

  test("the command to paste holds only the words the page means", async () => {
    expect(await foundBy(command, [3, 277, 468, 544])).toEqual([]);
  });

  test("every page draws what a hub sends, worst trouble first, in one order", async () => {
    expect(await foundBy(views, [2, 3, 4, 12, 31])).toEqual([]);
  });
});
