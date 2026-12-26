import { describe, expect, test } from "bun:test";

import { looksOf } from "@/lib/look";
import type { Machine } from "@/lib/machines";
import { actsOn, mendOf } from "@/lib/project-acts";
import type { Project } from "@/lib/projects";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const EVERY = ["back-up", "deploy", "roll-back"] as const;

const allowing = (...ops: readonly string[]) =>
  machine("edge-7", {
    host: {
      disks: [],
      ops: [...ops],
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T10:00:00Z",
      root: true,
      services: [],
      swap: null,
      updates: null,
    },
  });

const ALL = allowing("backup-project", "deploy", "project");

const KEPT = {
  backup: { last: { at: "2026-12-02T03:00:00Z", last: "ok" }, running: false },
  data: [{ path: "/data", volume: "devbox-shop-data-1" }],
  deployment: { kept: "1", live: "2", next: null },
  releases: [release("2"), release("1")],
} satisfies Partial<Project>;

const mendsOf = (shown: Project, on: Machine) =>
  looksOf({ items: [], machines: [on], now: NOW, projects: [shown] }).flatMap(
    (look) => (look.kind === "project" ? [[look.trouble, look.mend]] : [])
  );

describe("what a row can do to a project", () => {
  test("is every act its machine lets the hub ask for", () => {
    expect(actsOn(project("shop", KEPT), ALL)).toEqual([
      "deploy",
      "roll-back",
      "back-up",
    ]);
  });

  test("leaves out what its machine does not allow, or that has nothing to work on", () => {
    expect(actsOn(project("shop", KEPT), allowing("deploy"))).toEqual([
      "deploy",
      "roll-back",
    ]);
    expect(actsOn(project("shop"), ALL)).toEqual(["deploy"]);
    expect(actsOn(project("shop", KEPT), machine("edge-7"))).toEqual([]);
    expect(actsOn(project("shop", KEPT), null)).toEqual([]);
  });

  test("offers no other release while one is on its way", () => {
    const busy = project("shop", {
      ...KEPT,
      deployment: { kept: "1", live: "2", next: "3" },
    });

    expect(actsOn(busy, ALL)).toEqual(["back-up"]);
  });
});

describe("the act that mends a trouble", () => {
  test.each([
    ["backup", "back-up"],
    ["down", "roll-back"],
    ["failed", "deploy"],
    ["locked", "add-key"],
    ["stale", "back-up"],
  ] as const)("of %s is %s when all can be done", (trouble, act) => {
    expect(mendOf(trouble, EVERY, ALL)).toBe(act);
  });

  test("is the next best when the best cannot be done, and none while it waits", () => {
    expect(mendOf("down", ["deploy"], ALL)).toBe("deploy");
    expect(mendOf("failed", ["back-up"], ALL)).toBeNull();
    expect(mendOf("backup", [], null)).toBeNull();
  });

  test("is offered once for a project that is down because its deploy failed", () => {
    const down = project("shop", {
      ...KEPT,
      releases: [release("3", { outcome: "failed" }), ...KEPT.releases],
      running: false,
    });

    expect(mendsOf(down, ALL)).toEqual([
      ["failed", null],
      ["down", "roll-back"],
    ]);
  });

  test("is to allow it on a machine that lets the hub do nothing", () => {
    expect(
      mendsOf(project("shop", { running: false }), machine("edge-7"))
    ).toEqual([["down", "allow"]]);
  });
});
