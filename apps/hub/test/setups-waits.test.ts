import { describe, expect, test } from "bun:test";

import { exactTime } from "@/lib/activity";
import { dayOf } from "@/lib/readout";
import {
  broughtWords,
  pressedWords,
  stateWords,
  waitingWords,
  waitsFor,
} from "@/lib/setups-waits";

import {
  item,
  setupOf,
  waitOf,
} from "../../../packages/cli/test/support/setups";
import type { SetupWait } from "../../../packages/machine/src/setup";

const GO = item("tool", "go");
const WORK = { ...item("account", "claudeAgent:claudeAgent_2"), name: "Work" };

const wait = (over: Partial<SetupWait> = {}) => waitOf("mini", [GO], over);

const owner = { isOff: false, label: "Try again", mayGive: true, name: "mini" };

describe("a row of what waits", () => {
  test("names the things as the setup does, and one it lists no more by its id", () => {
    const setup = setupOf(["mini"], [{ ...GO, name: "Go" }, WORK]);

    expect(broughtWords(setup, waitOf("mini", [GO, WORK]))).toBe("Go and Work");
    expect(broughtWords(setup, waitOf("mini", [item("app", "rex")]))).toBe(
      "rex"
    );
  });

  test("says who pressed, when, and until which day", () => {
    const { at, until } = wait();

    expect(pressedWords(wait())).toBe(
      `made-up-owner, ${exactTime(at)}. Until ${dayOf(Date.parse(until))}`
    );
  });

  test("is only of its own machine, however the name is written", () => {
    const other = waitOf("laptop", [GO], { id: "w2" });

    expect(waitsFor({ waits: [wait(), other] }, "MINI")).toEqual([wait()]);
  });

  test("has nothing more to say while it only waits", () => {
    expect(stateWords(wait(), owner)).toBeNull();
  });

  const NO_SPACE = "no space left on device.";

  test.each<
    readonly [string, Partial<SetupWait>, Partial<typeof owner>, string]
  >([
    ["on its way", { state: "going" }, {}, "On the way now."],
    [
      "tried once",
      { tries: 1, trouble: NO_SPACE },
      {},
      "no space left on device. The hub tries once more.",
    ],
    [
      "stopped",
      { state: "stopped", tries: 2, trouble: NO_SPACE },
      {},
      "no space left on device. The hub tries no more. Press Try again on the line of mini.",
    ],
    [
      "stopped, for a machine that is off",
      { state: "stopped", tries: 2, trouble: NO_SPACE },
      { isOff: true },
      "no space left on device. The hub tries no more. Choose Give it what it lacks in the menu of mini.",
    ],
    [
      "stopped, for somebody who may press nothing",
      { state: "stopped", tries: 2 },
      { mayGive: false },
      "It stopped, and said nothing. The hub tries no more. An owner can press for it again.",
    ],
    [
      "left for a restart",
      { state: "needs-restart" },
      { label: "Go on" },
      "What is left restarts T3 Code, which ends the agent sessions open in it. Press Go on on the line of mini.",
    ],
    [
      "left for a restart, on a machine that is off",
      { state: "needs-restart" },
      { isOff: true },
      "What is left restarts T3 Code, which ends the agent sessions open in it. Press for it again once mini is back.",
    ],
    [
      "of somebody who is no owner any more",
      { state: "no-owner" },
      { label: "Update" },
      "made-up-owner is no owner any more, so the hub gives nothing of this. Press Update on the line of mini.",
    ],
  ])("that is %s says so, and what to press", (_, over, by, words) => {
    expect(stateWords(wait(over), { ...owner, ...by })).toBe(words);
  });

  test.each<readonly [string, readonly SetupWait[], boolean]>([
    [
      "mini is offline. It gets this when it is back, and no agent session ends for it.",
      [wait(), wait({ tries: 1, trouble: "It said no." })],
      true,
    ],
    [
      "mini is offline. It gets what the hub still tries when it is back, and no agent session ends for it.",
      [wait(), wait({ state: "stopped" })],
      true,
    ],
    [
      "mini gets what the hub still tries by itself, and no agent session ends for it.",
      [wait({ state: "needs-restart" }), wait()],
      false,
    ],
    [
      "mini gets this by itself, and no agent session ends for it.",
      [wait()],
      false,
    ],
    [
      "mini gets none of this before somebody presses again.",
      [wait({ state: "stopped" }), wait({ state: "no-owner" })],
      true,
    ],
    ["Nothing waits for mini now.", [], true],
  ])("says above them all %p", (words, waits, isOff) => {
    expect(waitingWords(waits, { isOff, name: "mini" })).toBe(words);
  });
});
