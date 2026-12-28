import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { keepSame, readOnce, remember, saysTheSame } from "@/lib/same";

const answer = () => ({
  machines: [
    { load: 1, name: "edge-7", units: ["ssh", "cron"] },
    { load: 2, name: "edge-9", units: ["ssh"] },
  ],
  tailscale: true,
});

describe("an answer beside the one before", () => {
  test("is the one before when it says the same", () => {
    const had = answer();

    expect(keepSame(had, answer())).toBe(had);
  });

  test("keeps every part that says the same, and only those", () => {
    const [same, had, next] = [
      { load: 1, name: "edge-7", units: ["ssh", "cron"] },
      { load: 2, name: "edge-9", units: ["ssh"] },
      { load: 3, name: "edge-9", units: ["ssh"] },
    ];

    const before = [same, had];
    const after = [structuredClone(same), next];

    expect(keepSame(before, after)).toBe(after);
    expect(after).toEqual([same, { ...had, load: 3 }]);
    expect(after[0]).toBe(same);
    expect(next.units).toBe(had.units);
  });

  test.each([
    ["a part went", { a: 1, b: 2 }, { a: 1 }],
    ["a part came", { a: 1 }, { a: 1, b: null }],
    ["a list got shorter", [1, 2], [1]],
    ["the same parts came in another order", [1, 2], [2, 1]],
    ["a list became a table", [], {}],
    ["nothing became something", null, {}],
    ["a part is named as every object's is", {}, { constructor: 1 }],
  ])("is the new one when %s", (_, had, next) => {
    const said = structuredClone(next);

    expect(keepSame(had, next)).not.toBe(had);
    expect(keepSame(had, next)).toEqual(said);
  });
});

describe("a schema that reads once", () => {
  const schema = readOnce(z.object({ name: z.string() }));

  test("hands back what it made of the very same object", () => {
    const raw = { name: "edge-7" };

    expect(schema.parse(raw)).toBe(schema.parse(raw));
    expect(schema.parse({ name: "edge-7" })).not.toBe(schema.parse(raw));
  });

  test("says what is wrong, each time", () => {
    const raw = { name: 7 };

    for (const _ of [1, 2]) {
      expect(schema.safeParse(raw).error?.issues[0]?.path).toEqual(["name"]);
    }
  });
});

test("what is remembered is made again only when something it is made of changes", () => {
  let made = 0;

  const named = remember((machine: { name: string }, prefix: string) => {
    made += 1;

    return `${prefix} ${machine.name}`;
  });

  const machine = { name: "edge-7" };

  expect(named(machine, "on")).toBe("on edge-7");
  expect(named(machine, "on")).toBe("on edge-7");
  expect(made).toBe(1);
  expect(named(machine, "at")).toBe("at edge-7");
  expect(named({ name: "edge-7" }, "at")).toBe("at edge-7");
  expect(made).toBe(3);
});

test("a row says the same until one of its props or an age it shows is another", () => {
  const row = { name: "edge-7" };

  const isSame = saysTheSame(({ now }: { now: number; row: typeof row }) => [
    `${Math.floor(now / 60)}m`,
  ]);

  expect(isSame({ now: 60, row }, { now: 119, row })).toBe(true);
  expect(isSame({ now: 60, row }, { now: 120, row })).toBe(false);
  expect(isSame({ now: 60, row }, { now: 60, row: { ...row } })).toBe(false);
});
