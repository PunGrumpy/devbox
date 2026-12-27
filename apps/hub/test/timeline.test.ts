import { describe, expect, test } from "bun:test";

import type { Run } from "@/lib/machines";
import type { Change } from "@/lib/record";
import { endedOf, happeningsFound, timeline, titleOf } from "@/lib/timeline";
import type { ActivityShow } from "@/lib/timeline";

import { machine } from "./support/live-page";
import { change } from "./support/record";

const run = (id: string, over: Partial<Run> = {}) =>
  ({
    id,
    endedAt: null,
    startedAt: "2026-12-02T09:00:01.000Z",
    status: "ok",
    tail: [],
    what: "update",
    ...over,
  }) satisfies Run;

const told = (
  changes: readonly Change[],
  runs: Run[],
  { hasOlder = false }: { hasOlder?: boolean } = {}
) =>
  timeline({ changes, hasOlder, machines: [machine("edge-7", { runs })] }).map(
    ({ change: asked, ran }) => [asked?.id ?? null, ran?.run.id ?? null]
  );

describe("what happened, as one list", () => {
  test("puts a run on the row of the change that started it", () => {
    expect(told([change(1, { outcome: "started" })], [run("a")])).toEqual([
      [1, "a"],
    ]);
  });

  test("pairs a run with the nearest of two changes, and gives each change one run", () => {
    const changes = [
      change(2, { at: "2026-12-02T09:01:00.000Z" }),
      change(1, { at: "2026-12-02T09:00:00.000Z" }),
    ];

    expect(
      told(changes, [
        run("b", { startedAt: "2026-12-02T09:01:02.000Z" }),
        run("a"),
      ])
    ).toEqual([
      [2, "b"],
      [1, "a"],
    ]);
  });

  test("pairs across clocks that disagree by a minute, either way", () => {
    for (const startedAt of [
      "2026-12-02T09:01:00.000Z",
      "2026-12-02T08:59:00.000Z",
    ]) {
      expect(told([change(1)], [run("a", { startedAt })])).toEqual([[1, "a"]]);
    }
  });

  test.each([
    ["another kind", {}, { what: "apply" }],
    ["another machine", { machine: "edge-9" }, {}],
    ["one the machine refused", { outcome: "refused" }, {}],
    ["one that did not start", { outcome: "failed" }, {}],
    ["one long before", {}, { startedAt: "2026-12-02T09:05:00.000Z" }],
  ] as const satisfies readonly (readonly [
    string,
    Partial<Change>,
    Partial<Run>,
  ])[])("gives a run its own row beside %s", (_, asked, ran) => {
    expect(told([change(1, asked)], [run("a", ran)])).toHaveLength(2);
  });

  test("goes newest first, whether a row is a change or a run", () => {
    expect(
      told(
        [
          change(2, { at: "2026-12-02T11:00:00.000Z", machine: null }),
          change(1, { at: "2026-12-02T07:00:00.000Z", machine: null }),
        ],
        [run("a")]
      )
    ).toEqual([
      [2, null],
      [null, "a"],
      [1, null],
    ]);
  });

  test("holds back a run from before the oldest change it has while the hub has older ones", () => {
    const changes = [change(5, { action: "reboot" })];
    const runs = [run("old", { startedAt: "2026-12-01T09:00:00.000Z" })];

    expect(told(changes, runs, { hasOlder: true })).toEqual([[5, null]]);
    expect(told(changes, runs)).toEqual([
      [5, null],
      [null, "old"],
    ]);
  });

  test("keeps a run whose start is not a time, last", () => {
    expect(told([change(1)], [run("a", { startedAt: "soon" })])).toEqual([
      [1, null],
      [null, "a"],
    ]);
  });
});

const fleet = (runs: Run[]) => [machine("edge-7", { runs })];

const ALL = timeline({
  changes: [
    change(4, {
      about: { project: "shop" },
      action: "deploy",
      outcome: "refused",
    }),
    change(3, { by: { kind: "agent" }, machine: "core-4" }),
    change(2, { action: "reboot" }),
    change(1, { outcome: "started" }),
  ],
  hasOlder: false,
  machines: fleet([
    run("a", { status: "failed", tail: ["error: no space left on device"] }),
    run("b", { startedAt: "2026-12-01T09:00:00.000Z", what: "tunnel" }),
  ]),
});

const found = (show: ActivityShow, query = "") =>
  happeningsFound(ALL, show, query).map(
    ({ change: asked, ran }) => asked?.id ?? ran?.run.id
  );

describe("what a tab and the search find", () => {
  test("setup runs are the runs, and the changes that ask for one", () => {
    expect(found("setup")).toEqual([3, 1, "b"]);
  });

  test("failed is what was refused or failed, and a run that failed after it started", () => {
    expect(found("failed")).toEqual([4, 1]);
  });

  test("the search looks at what, who, where and how it ended", () => {
    expect(found("all", "  SHOP ")).toEqual([4]);
    expect(found("all", "an agent")).toEqual([3]);
    expect(found("all", "core-4")).toEqual([3]);
    expect(found("all", "refused")).toEqual([4]);
    expect(found("failed", "edge-7")).toEqual([4, 1]);
    expect(found("all", "nothing like it")).toEqual([]);
  });
});

test("a run nobody here asked for reads as a change does", () => {
  const [alone] = timeline({
    changes: [],
    hasOlder: false,
    machines: fleet([run("a", { what: "apply" })]),
  });

  const [asked] = timeline({
    changes: [change(1, { action: "apply" })],
    hasOlder: false,
    machines: [],
  });

  if (alone === undefined || asked === undefined) {
    throw new Error("a row is missing");
  }

  expect(titleOf(alone)).toBe(titleOf(asked));
  expect(endedOf(alone)).toBe("Done");
});
