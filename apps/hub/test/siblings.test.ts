import { describe, expect, test } from "bun:test";

import type { Route } from "@/lib/route";
import { siblingsOf } from "@/lib/siblings";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";

const API = project("api", {
  releases: [release("2", { outcome: "failed", step: "build" })],
});

const FLEET = {
  machines: [
    machine("edge-10"),
    machine("edge-7"),
    machine("edge-9", { state: "offline" }),
  ],
  projects: [project("shop", { machine: "edge-9" }), API, project("shop")],
};

const said = (route: Route, fleet = FLEET) =>
  siblingsOf(route, fleet).map(({ label, on, state }) => [
    on === null ? label : `${label} on ${on}`,
    state.said,
  ]);

describe("what a page can switch to", () => {
  test("is every machine by name on a machine's page, each with how it stands", () => {
    expect(said({ kind: "machine", name: "edge-7", tab: "overview" })).toEqual([
      ["edge-7", "online"],
      ["edge-9", "offline"],
      ["edge-10", "online"],
    ]);
  });

  test("is every project on a project's page, with the machine where two share a name", () => {
    expect(
      said({
        kind: "project",
        machine: "edge-7",
        name: "shop",
        tab: "overview",
      })
    ).toEqual([
      ["api", "its last deploy failed"],
      ["shop on edge-7", "live"],
      ["shop on edge-9", "live"],
    ]);
  });

  test("keeps the tab that shows, and leaves behind what only this one has", () => {
    const next = siblingsOf(
      { kind: "machine", name: "EDGE-7", tab: "logs", unit: "ssh.service" },
      FLEET
    );

    expect(next.map(({ to }) => to)).toContainEqual({
      kind: "machine",
      name: "edge-9",
      tab: "logs",
    });
    expect(next.find(({ isCurrent }) => isCurrent)?.label).toBe("edge-7");
  });

  test("each carry what their mark is drawn from", () => {
    const [first] = siblingsOf(
      { kind: "project", machine: "edge-7", name: "shop", tab: "overview" },
      FLEET
    );

    expect(first?.subject).toEqual({
      kind: "project",
      project: API,
    });
  });

  test("is nothing where there is no other, or on a page about neither", () => {
    const alone = { machines: [machine("edge-7")], projects: [] };

    expect(
      said({ kind: "machine", name: "edge-7", tab: "overview" }, alone)
    ).toEqual([]);
    expect(said({ kind: "machines", state: null })).toEqual([]);
  });

  test("still leads to the others from an address that names none of them", () => {
    expect(
      said({ kind: "machine", name: "ghost", tab: "overview" })
    ).toHaveLength(3);
  });
});
