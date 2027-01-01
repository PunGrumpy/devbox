import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { getsWords, linkedOf, makingOf } from "@/lib/setups-form";
import { answered } from "@/lib/setups-link";
import { joinedIn, joinedWords, joiningAll } from "@/lib/setups-second";

import { item, setupOf } from "../../../packages/cli/test/support/setups";
import { account, setUp } from "./support/copying";
import { offline } from "./support/setups-pair";

const WORK = { accounts: [account("claudeAgent_work", "Work")] };
const ALL = { apps: ["t3"], tools: ["go"] } as const;
const LISTED = item("account", "claudeAgent:claudeAgent_work");

describe("what the page says of a machine before it shares a setup", () => {
  test.each([
    [
      "that has it all",
      setUp("laptop", ALL, WORK),
      "Gets nothing. It has it all",
      "laptop has the same already.",
    ],
    [
      "that lacks some",
      setUp("laptop", { apps: ["t3"] }, WORK),
      "Gets 1 tool",
      "laptop would get 1 tool.",
    ],
    [
      "that is off, so nobody knows what it has",
      offline(setUp("laptop", ALL, WORK)),
      "Gets what it lacks when it is back",
      "laptop is offline, and would get what it lacks when it is back.",
    ],
    [
      "that takes nothing now",
      setUp("laptop", { apps: ["t3"] }, { ...WORK, spoke: "untrusted" }),
      "Lacks 1 tool. It takes nothing now",
      "laptop would get 1 tool. It takes nothing now.",
    ],
  ] satisfies readonly (readonly [string, Machine, string, string])[])(
    "%s",
    (_, laptop, links, joins) => {
      const machines = [setUp("desk-1", ALL, WORK), laptop];

      const { setup } = joiningAll(
        setupOf(["desk-1"], [LISTED, item("app", "t3"), item("tool", "go")]),
        [laptop],
        machines
      );

      const joined =
        joinedIn(setup, machines).get("laptop") ?? expect.unreachable();

      expect(getsWords(laptop, linkedOf(machines, [], null))).toBe(links);
      expect(joinedWords("laptop", joined)).toBe(joins);
    }
  );

  test("that has all it can have, without T3 Code to keep an account in", () => {
    const desk = setUp("desk-1", { tools: ["go"] }, WORK);
    const laptop = setUp("laptop", { tools: ["go"] });
    const machines = [desk, laptop];
    const linked = linkedOf(machines, [], null);

    const { setup } = joiningAll(
      setupOf(["desk-1"], [LISTED, item("tool", "go")]),
      [laptop],
      machines
    );

    const joined =
      joinedIn(setup, machines).get("laptop") ?? expect.unreachable();

    expect(getsWords(laptop, linked)).toBe("Gets nothing. It has all it can");
    expect(joinedWords("laptop", joined)).toBe(
      "laptop has all of it that it can."
    );
    expect([...linked.cannot.values()]).toEqual(["no T3 Code on laptop"]);
  });
});

const manyOn = (name: string, count: number) =>
  setUp(name, {
    skills: Array.from(
      { length: count },
      (_, at) => `acme-tools/agent-skills@skill-${at}`
    ),
  });

describe("more skills than a setup holds", () => {
  test.each([
    [100, null],
    [101, "A setup holds 100 skills at most. Untick 1 or more."],
    [600, "A setup holds 100 skills at most. Untick 500 or more."],
  ])("of %d says so before the press", (count, words) => {
    expect(linkedOf([manyOn("desk-1", count)], [], null).tooMany).toBe(words);
  });

  test("are rows that a person can untick, until few enough go in", () => {
    const machines = [manyOn("desk-1", 101), manyOn("laptop", 101)];
    const { groups } = linkedOf(machines, [], null);
    const [crowd] = groups;

    expect(crowd).toMatchObject({ title: "Skills on all of them" });
    expect(crowd?.rows).toHaveLength(101);

    const answers = answered([], crowd?.rows.slice(0, 1) ?? [], "there");
    const next = linkedOf(machines, answers, null);

    expect(next.tooMany).toBeNull();
    expect(next.groups[0]?.rows).toHaveLength(101);
    expect(makingOf(next, "Everyday").things).toHaveLength(100);
  });

  test("are no rows of their own while they fit", () => {
    expect(linkedOf([manyOn("desk-1", 100)], [], null)).toMatchObject({
      groups: [],
    });
  });
});
