import { describe, expect, test } from "bun:test";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { activity } from "./search/activity";
import { addMachine } from "./search/add-machine";
import { answers } from "./search/answers";
import { command } from "./search/command";
import { fleet } from "./search/fleet";
import { log } from "./search/log";
import { setup } from "./search/setup";
import { store } from "./search/store";
import { views } from "./search/views";

const clock = (ahead: number) =>
  ({ ahead, do: "clock", machine: "edge-7" }) as const;

const update = (after: number) =>
  ({
    after,
    action: "update",
    do: "ask",
    machine: "edge-7",
    works: true,
  }) as const;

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

  test("a change shows how its own run went, never how another one's did", async () => {
    const later = { do: "wait", ms: 40_000 } as const;
    const newest = { at: 0, do: "answer", works: true } as const;

    expect(await activity.broken([update(0), update(3000), newest])).toBeNull();

    expect(
      await activity.broken([
        update(1000),
        { do: "leave" },
        newest,
        update(2000),
      ])
    ).toBeNull();

    expect(
      await activity.broken([
        clock(90_000),
        update(2000),
        update(4000),
        later,
        update(2000),
        update(4000),
      ])
    ).toBeNull();

    expect(await foundBy(activity, [...seedsFrom(30), 168, 981])).toEqual([]);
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

  test("each number is the same wherever a page says it, and each link opens what it names", async () => {
    expect(
      await fleet.broken([
        {
          about: "trouble",
          on: "edge-7",
          trouble: {
            live: null,
            project: "shop",
            release: "4",
            trouble: "failed",
          },
        },
        { about: "visit", page: "#/look" },
      ])
    ).toBeNull();

    expect(await foundBy(fleet, seedsFrom(5))).toEqual([]);
  });
});
