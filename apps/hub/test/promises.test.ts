import { describe, expect, test } from "bun:test";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { addMachine } from "./search/add-machine";
import { command } from "./search/command";
import { log } from "./search/log";
import { setup } from "./search/setup";
import { setupFolders } from "./search/setup-folders";
import { sidebar } from "./search/sidebar";
import { store } from "./search/store";
import { views } from "./search/views";
import { worldOf } from "./search/world";
import { SKINS } from "./support/worlds";

describe("whatever order things happen in", () => {
  test("New machine shows a command whose code works for the name typed, and always has a way on", async () => {
    expect(await foundBy(addMachine, [1, 5, 7, 15, 1751])).toEqual([]);
  });

  test("the page never goes back to an older answer, and answers the next refresh", async () => {
    expect(await foundBy(store, [...seedsFrom(30), 196, 6430])).toEqual([]);
  });

  test("Setup keeps what the person ticked and lets go of each run it sent", async () => {
    expect(await foundBy(setup, seedsFrom(30))).toEqual([]);
  });

  test("a machine has all of a setup only while its folder holds every skill of it", async () => {
    expect(await foundBy(setupFolders, seedsFrom(150))).toEqual([]);
  });

  test("a run's log shows each line once, in order", async () => {
    expect(await foundBy(log, seedsFrom(30))).toEqual([]);
  });

  test("the sidebar stands where it was put, and comes over the page only for a mouse that rests", async () => {
    expect(await foundBy(sidebar, seedsFrom(300))).toEqual([]);
  });

  test("the command to paste holds only the words the page means", async () => {
    expect(await foundBy(command, [3, 277, 468, 544])).toEqual([]);
  });

  test("every page draws what a hub sends, worst trouble first, in one order", async () => {
    expect(await foundBy(views, [2, 3, 4, 12, 31])).toEqual([]);
  });

  test.each(SKINS)(
    "nobody jumps in %s, and at rest it has who and what the page has",
    async (_, skin) => {
      expect(await foundBy(worldOf(skin), seedsFrom(40))).toEqual([]);
    }
  );
});
