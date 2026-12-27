import { describe, expect, test } from "bun:test";

import { machinesIn, projectsIn } from "@/lib/nav";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";

const HOME = { kind: "overview" } satisfies Route;

const labels = ({ items }: ReturnType<typeof projectsIn>) =>
  items.map(({ label }) => label);

const many = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, at) => `${prefix}-${at + 1}`);

const failed = {
  releases: [release("2", { outcome: "failed", step: "build" }), release("1")],
};

describe("the projects the sidebar lists", () => {
  test("are all of them while they fit, one too many included", () => {
    const shown = projectsIn(
      many(6, "app").map((name) => project(name)),
      HOME
    );

    expect(labels(shown)).toEqual(many(6, "app"));
    expect(shown.rest).toBe(0);
  });

  test("are five of a hundred by name, with how many it leaves out", () => {
    const shown = projectsIn(
      many(100, "app").map((name) => project(name)),
      HOME
    );

    expect(labels(shown)).toEqual(many(5, "app"));
    expect(shown.rest).toBe(95);
  });

  test("take in what failed and what deploys, still by name", () => {
    const over = new Map<string, Partial<Project>>([
      ["app-90", failed],
      ["app-50", { deployment: { kept: null, live: "1", next: "2" } }],
    ]);

    const shown = projectsIn(
      many(100, "app").map((name) => project(name, over.get(name))),
      HOME
    );

    expect(labels(shown)).toContain("app-90");
    expect(labels(shown)).toEqual([
      "app-1",
      "app-2",
      "app-3",
      "app-50",
      "app-90",
    ]);
  });

  test("always hold the one the page shows", () => {
    const shown = projectsIn(
      many(100, "app").map((name) => project(name, failed)),
      { kind: "project", machine: "edge-7", name: "app-99", tab: "logs" }
    );

    expect(labels(shown).at(-1)).toBe("app-99");
    expect(shown.items).toHaveLength(5);
  });

  test("name their machine when two share a name, and only then", () => {
    expect(
      labels(
        projectsIn(
          [
            project("shop", { machine: "edge-9" }),
            project("api"),
            project("shop"),
          ],
          HOME
        )
      )
    ).toEqual(["api", "shop on edge-7", "shop on edge-9"]);
  });

  test.each([
    ["live", {}, undefined],
    ["its last deploy failed", failed, "Failed"],
    ["not running", { running: false }, "Not running"],
    ["offline", { ...failed, online: false }, "Offline"],
    [
      "not deployed",
      { deployment: { kept: null, live: null, next: null }, releases: [] },
      "Not deployed",
    ],
  ])("say one that is %s", (said, over, word) => {
    const [item] = projectsIn([project("shop", over)], HOME).items;

    expect(item?.state?.said).toBe(said);
    expect(item?.state?.word).toBe(word);
  });
});

describe("the machines the sidebar lists", () => {
  test("are five of two hundred and forty, the offline one left for the ones that answer", () => {
    const shown = machinesIn(
      {
        machines: many(240, "edge").map((name) =>
          machine(name, { state: name === "edge-2" ? "offline" : "online" })
        ),
      },
      HOME
    );

    expect(shown.items.map(({ label }) => label)).toEqual([
      "edge-1",
      "edge-3",
      "edge-4",
      "edge-5",
      "edge-6",
    ]);
    expect(shown.rest).toBe(235);
  });

  test("take in the one that needs the person now", () => {
    const shown = machinesIn(
      {
        machines: many(240, "edge").map((name) => machine(name)),
        marks: new Map([
          [
            "edge-200",
            {
              at: null,
              kind: "untrusted",
              machine: "edge-200",
              severity: "urgent",
            },
          ],
        ]),
      },
      HOME
    );

    expect(shown.items.at(-1)?.label).toBe("edge-200");
    expect(shown.items.at(-1)?.state?.said).toBe("needs you now");
  });
});
