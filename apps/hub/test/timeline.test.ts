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

const NODE = {
  agents: [],
  apps: [],
  host: "192.0.2.8",
  jump: null,
  name: "node-8",
  port: 22,
  skills: [],
  tools: [],
  user: "dev",
};

const installOf = (name: string) =>
  change(1, { about: { name }, action: "install" });

const told = (
  changes: readonly Change[],
  runs: Run[],
  {
    hasOlder = false,
    show = "all",
  }: { hasOlder?: boolean; show?: ActivityShow } = {}
) =>
  timeline({
    changes,
    hasOlder,
    show,
    machines: [machine("edge-7", { runs })],
  }).map(({ change: asked, ran }) => [asked?.id ?? null, ran?.run.id ?? null]);

const at = (second: number) =>
  new Date(Date.parse("2026-12-02T09:00:00.000Z") + second * 1000);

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

  test("gives a run from before the oldest change to none of these, since an older one may have asked", () => {
    const changes = [change(5, { at: "2026-12-02T09:01:00.000Z" })];

    expect(told(changes, [run("a")], { hasOlder: true })).toEqual([
      [5, null],
      [null, "a"],
    ]);
    expect(told(changes, [run("a")])).toEqual([[5, "a"]]);
  });

  test("holds no run back from the tabs that look for one", () => {
    const changes = [change(5, { action: "reboot" })];
    const runs = [run("old", { startedAt: "2026-12-01T09:00:00.000Z" })];

    for (const show of ["failed", "setup"] as const) {
      expect(told(changes, runs, { hasOlder: true, show })).toEqual([
        [5, null],
        [null, "old"],
      ]);
    }
  });

  test("keeps a run that failed in sight when the clock of its machine is a second behind", () => {
    const failed = run("a", {
      startedAt: "2026-12-02T08:59:59.000Z",
      status: "failed",
    });

    for (const show of ["all", "failed", "setup"] as const) {
      expect(
        told([change(1, { outcome: "started" })], [failed], {
          hasOlder: true,
          show,
        })
      ).toEqual([
        [1, null],
        [null, "a"],
      ]);
    }
  });

  test.each([
    [-60, 60],
    [-31, 60],
    [0, 60],
    [31, 60],
    [60, 60],
    [-60, 61],
    [60, 61],
    [-45, 80],
    [45, 80],
  ])(
    "keeps two people's runs apart on a machine whose clock is %i seconds off, with %i between them",
    (off, between) => {
      const first = Date.parse("2026-12-02T09:00:00.000Z");

      const after = (seconds: number) =>
        new Date(first + seconds * 1000).toISOString();

      const pairs = told(
        [change(2, { at: after(between) }), change(1, { at: after(0) })],
        [
          run("second", { startedAt: after(between + off) }),
          run("first", { startedAt: after(off) }),
        ]
      );

      expect(pairs).toEqual([
        [2, "second"],
        [1, "first"],
      ]);
    }
  );

  test("pairs two changes of one moment in the order they were asked for", () => {
    const second = run("b", { startedAt: "2026-12-02T09:00:04.000Z" });

    expect(told([change(2), change(1)], [second, run("a")])).toEqual([
      [2, "b"],
      [1, "a"],
    ]);
  });

  test.each([
    ["its own came first", ["a", "b"]],
    ["another one is nearer", ["b", "a"]],
  ])(
    "leaves a change without a run while one of two is of a change it has not read, though %s",
    (_, [near = "", far = ""]) => {
      const runs = [
        run(far, { startedAt: "2026-12-02T09:00:04.000Z" }),
        run(near),
      ];

      expect(told([change(1)], runs)).toEqual([
        [null, far],
        [null, near],
        [1, null],
      ]);
    }
  );

  test("leaves every change alone that a run too many could be of", () => {
    const changes = [
      change(2, { at: at(100).toISOString() }),
      change(1, { at: at(0).toISOString() }),
    ];

    const runs = [
      run("c", { startedAt: at(200).toISOString() }),
      run("b", { startedAt: at(101).toISOString() }),
      run("a", { startedAt: at(1).toISOString() }),
    ];

    expect(told(changes, runs)).toEqual([
      [null, "c"],
      [null, "b"],
      [2, null],
      [null, "a"],
      [1, null],
    ]);
  });

  test("pairs an install only with the change that names the same machine", () => {
    const runs = [run("a", { install: NODE, what: "install" })];

    expect(told([installOf("node-8")], runs)).toEqual([[1, "a"]]);
    expect(told([installOf("node-9")], runs)).toHaveLength(2);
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
  show: "all",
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
    show: "all",
    machines: fleet([run("a", { what: "apply" })]),
  });

  const [asked] = timeline({
    changes: [change(1, { action: "apply" })],
    hasOlder: false,
    show: "all",
    machines: [],
  });

  if (alone === undefined || asked === undefined) {
    throw new Error("a row is missing");
  }

  expect(titleOf(alone)).toBe(titleOf(asked));
  expect(endedOf(alone)).toBe("Done");
});
