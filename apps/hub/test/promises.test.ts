import { describe, expect, test } from "bun:test";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { addMachine } from "./search/add-machine";
import { answers } from "./search/answers";
import { command } from "./search/command";
import { log } from "./search/log";
import { setup } from "./search/setup";
import { store } from "./search/store";
import { views } from "./search/views";

describe("whatever order things happen in", () => {
  test("New machine shows a command whose code works for the name typed, and always has a way on", async () => {
    expect(await foundBy(addMachine, [1, 5, 7, 15, 1751])).toEqual([]);
  });

  test("the page never goes back to an older answer, and answers the next refresh", async () => {
    expect(await foundBy(store, [...seedsFrom(30), 196, 6430])).toEqual([]);
  });

  test("a list shows what each answer said, and never goes back to an older one", async () => {
    const late = { at: 0, do: "answer", works: true } as const;
    const failed = { at: 1, do: "answer", works: false } as const;
    const ask = { do: "ask" } as const;
    const wait = { do: "wait", ms: 1000 } as const;

    expect(await answers.broken([ask, late])).toBeNull();
    expect(await answers.broken([ask, failed, late])).toBeNull();

    expect(
      await answers.broken([
        ask,
        late,
        { do: "change" },
        { do: "open", store: "people" },
        wait,
      ])
    ).toBeNull();

    expect(await foundBy(answers, [...seedsFrom(30), 92, 173])).toEqual([]);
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
