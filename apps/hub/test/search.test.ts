import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import {
  anchorOf,
  mark,
  NO_OFFERS,
  offersOf,
  quoted,
  search,
  suggest,
} from "@/lib/search";
import type { Offers } from "@/lib/search";

import { machine as machineNamed } from "./support/machine";
import { project } from "./support/projects";

const NOW = Date.parse("2026-01-01T00:00:00Z");

const machine = (name: string, os: string, over: Partial<Machine> = {}) =>
  machineNamed(name, {
    kind: "computer",
    spoke: null,
    tailscale: {
      dns: `${name}.tail1234.ts.net`,
      ip: "tailscale-ip-21",
      lastSeen: null,
      online: true,
      os,
    },
    ...over,
  });

const fleet = [
  machine("edge-7", "linux"),
  machine("studio", "macOS", { kind: "mac" }),
  machine("edge-9", "linux", { state: "offline" }),
];

const names = (query: string) =>
  search({ machines: fleet }, query, NOW).groups.flatMap(({ hits }) =>
    hits.map(({ title }) => title.map(({ text }) => text).join(""))
  );

const pageKeys = (query: string) =>
  search({ machines: fleet }, query, NOW)
    .groups.filter(({ label }) => label === "Pages")
    .flatMap(({ hits }) => hits.map(({ key }) => key));

describe("a search as a sentence quotes it", () => {
  test("stands as typed while it is short", () => {
    expect(quoted("  edge 7 ")).toBe("edge 7");
  });

  test("is cut where a paste would push what follows off the page", () => {
    expect(quoted("x".repeat(200_000))).toBe(`${"x".repeat(60)}…`);
  });

  test("is never cut through a letter", () => {
    expect(quoted(`x${"\uD83D\uDE00".repeat(61)}`)).toBe(
      `x${"\uD83D\uDE00".repeat(29)}…`
    );
  });
});

describe("mark", () => {
  test("splits text around what the query matched, whatever the case", () => {
    expect(mark("Edge-7 edge", "edge")).toEqual([
      { at: 0, hit: true, text: "Edge" },
      { at: 4, hit: false, text: "-7 edge" },
    ]);
  });

  test("marks one run for a word, the first that starts a word", () => {
    expect(mark("ready, see edge-7", "e")).toEqual([
      { at: 0, hit: false, text: "ready, see " },
      { at: 11, hit: true, text: "e" },
      { at: 12, hit: false, text: "dge-7" },
    ]);
    expect(mark("ready", "e")).toEqual([
      { at: 0, hit: false, text: "r" },
      { at: 1, hit: true, text: "e" },
      { at: 2, hit: false, text: "ady" },
    ]);
  });

  test("reads runs that touch as one", () => {
    expect(mark("edge-7 box", "edge -7")).toEqual([
      { at: 0, hit: true, text: "edge-7" },
      { at: 6, hit: false, text: " box" },
    ]);
  });

  test("leaves text whole without a query", () => {
    expect(mark("edge-7", "  ")).toEqual([
      { at: 0, hit: false, text: "edge-7" },
    ]);
  });

  test("reads a query as text, not as a pattern", () => {
    expect(mark("a.b axb", "a.b")).toEqual([
      { at: 0, hit: true, text: "a.b" },
      { at: 3, hit: false, text: " axb" },
    ]);
    expect(mark("abc", "(")).toEqual([{ at: 0, hit: false, text: "abc" }]);
  });
});

describe("search", () => {
  test("finds nothing for an empty query", () => {
    expect(search({ machines: fleet }, " ", NOW)).toEqual({
      count: 0,
      groups: [],
    });
  });

  test("finds a machine by name, address, system or state", () => {
    expect(names("studio")).toEqual(["studio"]);
    expect(names("studio.tail1234")).toEqual(["studio"]);
    expect(names("linux")).toEqual(["edge-7", "edge-9"]);
    expect(names("offline")).toEqual(["edge-9", "Offline"]);
    expect(names("mac")).toEqual(["studio", "Machines"]);
  });

  test("finds a machine as online whether its T3 Code answers or not", () => {
    const linked = machine("edge-3", "linux", {
      t3: {
        environmentId: "env-1",
        label: "edge-3",
        latencyMs: null,
        link: {
          access: "read",
          expiresAt: "2026-01-02T00:00:00Z",
          status: "unreachable",
          urls: [],
        },
        url: null,
        version: null,
      },
    });

    const found = (query: string) =>
      search({ machines: [...fleet, linked] }, query, NOW).groups.flatMap(
        ({ hits }) =>
          hits.flatMap(({ to }) => (to.kind === "machine" ? [to.name] : []))
      );

    expect(found("online")).toEqual(["studio", "edge-7", "edge-3"]);
  });

  test("finds the list of machines in one state, as the Machines page filters it", () => {
    expect(pageKeys("offline")).toEqual(["#/machines?state=offline"]);
    expect(pageKeys("online")).toEqual(["#/machines?state=online"]);
    expect(pageKeys("state")).toEqual([
      "#/machines?state=online",
      "#/machines?state=offline",
    ]);
  });

  test("finds a page by its name, after the machines, and goes to it", () => {
    const { groups } = search({ machines: fleet }, "activ", NOW);

    expect(groups.map(({ label }) => label)).toEqual(["Pages"]);
    expect(groups[0]?.hits.map(({ key, to }) => [key, to])).toEqual([
      ["#/activity", { kind: "activity", show: "all" }],
    ]);
    expect(names("api")).toEqual(["Marketplace", "Agent access"]);
    expect(names("agents")).toEqual(["Factory"]);
    expect(names("market")).toEqual(["Marketplace"]);
    expect(names("settings")).toEqual([
      "Settings",
      "Appearance",
      "Shortcuts",
      "General",
      "People",
      "Agent access",
      "Notices",
    ]);
    expect(names("theme")).toEqual(["Appearance"]);
    expect(names("general")).toEqual(["General"]);
    expect(names("profile")).toEqual(["Settings"]);
    expect(names("sign out")).toEqual(["Settings"]);
    expect(names("topo")).toEqual(["Topology"]);
    expect(names("setup")).toEqual(["Setups", "Files of a setup"]);
    expect(names("dotf")).toEqual(["Files of a setup"]);
  });

  test("finds a page by a plain word for what it holds, not only by its name", () => {
    expect(names("runs")).toEqual(["Activity"]);
    expect(names("log")).toEqual(["Activity", "Topology", "Settings"]);
    expect(names("who asked")).toEqual(["Activity"]);
    expect(names("audit")).toEqual(["Activity"]);
    expect(names("failed run")).toEqual(["Activity"]);
    expect(names("slack")).toEqual(["Marketplace"]);
    expect(names("ntfy")).toEqual(["Marketplace"]);
    expect(names("signed")).toEqual(["Notices"]);
    expect(names("waiting")).toEqual(["Factory"]);
    expect(names("rex")).toEqual(["Factory"]);
    expect(names("cloudflare")).toEqual(["Marketplace"]);
    expect(names("home")).toEqual(["Home"]);
    expect(names("overview")).toEqual(["Home"]);
    expect(names("network")).toEqual(["Topology"]);
    expect(names("map")).toEqual(["Topology"]);
    expect(names("starship")).toEqual(["Files of a setup"]);
    expect(names("zsh")).toEqual(["Files of a setup"]);
    expect(names("aliases")).toEqual(["Files of a setup"]);
  });

  test("a machine's hit goes to the machine", () => {
    const [hit] =
      search({ machines: fleet }, "studio", NOW).groups[0]?.hits ?? [];

    expect(hit?.key).toBe("#/machines/studio");
    expect(hit?.to).toEqual({
      kind: "machine",
      name: "studio",
      tab: "overview",
    });
  });

  test("a machine typed by its name comes first, then names that start with it, with each system still together", () => {
    const many = [
      machine("lab-edge-1", "linux"),
      machine("edge-10", "linux"),
      machine("Edge-1", "linux"),
      machine("edge-1-studio", "macOS", { kind: "mac" }),
    ];

    const first = (query: string) =>
      search({ machines: many }, query, NOW).groups.flatMap(({ hits }) =>
        hits.flatMap(({ to }) => (to.kind === "machine" ? [to.name] : []))
      );

    expect(first("edge-1")).toEqual([
      "Edge-1",
      "edge-10",
      "lab-edge-1",
      "edge-1-studio",
    ]);
    expect(first(" edge-1 online")[0]).toBe("Edge-1");
    expect(first("edge-10")).toEqual(["edge-10"]);
    expect(first("lab")).toEqual(["lab-edge-1"]);
    expect(first("edge")).toEqual([
      "edge-1-studio",
      "edge-10",
      "Edge-1",
      "lab-edge-1",
    ]);
  });

  test("needs every word of the query", () => {
    expect(names("edge offline")).toEqual(["edge-9"]);
    expect(names("edge studio")).toEqual([]);
  });

  test("groups hits by system and numbers them in the order shown", () => {
    const { count, groups } = search({ machines: fleet }, "e", NOW);

    expect(count).toBe(18);
    expect(groups.map(({ label }) => label)).toEqual([
      "Linux",
      "macOS",
      "Pages",
    ]);
    expect(
      groups.flatMap(({ hits }) =>
        hits.map(({ index, key }) => `${index}:${key}`)
      )
    ).toEqual([
      "0:#/machines/edge-7",
      "1:#/machines/edge-9",
      "2:#/machines/studio",
      "3:#/",
      "4:#/look",
      "5:#/machines",
      "6:#/machines?state=online",
      "7:#/machines?state=offline",
      "8:#/setups",
      "9:#/dotfiles",
      "10:#/storage",
      "11:#/marketplace",
      "12:#/settings",
      "13:#/settings/appearance",
      "14:#/settings/general",
      "15:#/settings/people",
      "16:#/settings/agents",
      "17:#/settings/notices",
    ]);
  });

  test("says a machine's state and what it is first, not how one of its apps answers", () => {
    const [group] = search({ machines: fleet }, "edge-7", NOW).groups;

    const said = (group?.hits[0]?.excerpt ?? [])
      .map(({ text }) => text)
      .join("");

    expect(said).toStartWith("Online");
    expect(said).not.toContain("T3 Code");
  });

  test("marks the match in the title and in the excerpt", () => {
    const [group] = search({ machines: fleet }, "edge-7", NOW).groups;
    const [hit] = group?.hits ?? [];

    expect(hit?.title).toEqual([{ at: 0, hit: true, text: "edge-7" }]);
    expect(
      hit?.excerpt.filter(({ hit: matched }) => matched).map(({ text }) => text)
    ).toEqual(["edge-7"]);
  });
});

test("a card id is derived from the machine name", () => {
  expect(anchorOf("edge-7")).toBe("machine-edge-7");
});

describe("what search offers before anything is typed", () => {
  test("is the first machines, then each page once, with no filter of the machine list", () => {
    const { count, groups } = suggest({ machines: fleet }, NOW);

    expect(groups.map(({ label }) => label)).toEqual(["Machines", "Pages"]);
    expect(groups[0]?.hits.map(({ key }) => key)).toEqual([
      "#/machines/edge-7",
      "#/machines/studio",
      "#/machines/edge-9",
    ]);
    expect(groups[1]?.hits.map(({ key }) => key)).toEqual([
      "#/",
      "#/look",
      "#/machines",
      "#/setups",
      "#/backups",
      "#/dotfiles",
      "#/storage",
      "#/agents",
      "#/activity",
      "#/topology",
      "#/marketplace",
      "#/settings",
    ]);
    expect(count).toBe(15);
  });

  test("with no machine is the pages alone", () => {
    expect(
      suggest({ machines: [] }, NOW).groups.map(({ label }) => label)
    ).toEqual(["Pages"]);
  });
});

const keysWith = (offers: Offers) =>
  [
    ...search({ machines: fleet }, "hetzner", NOW, offers).groups,
    ...suggest({ machines: fleet }, NOW, offers).groups,
  ].flatMap(({ hits }) => hits.map(({ key }) => key));

describe("what a hub offers", () => {
  const all = { deploys: true };

  test("is everything to an owner, and to a person whose role the hub does not say", () => {
    const everything = [
      "backup-setup",
      "new-database",
      "new-machine",
      "new-project",
      "new-setup",
      "projects",
    ];

    for (const role of ["owner", undefined] as const) {
      expect([...offersOf(all, role)].map(String).toSorted()).toEqual(
        everything
      );
    }
  });

  test("is its pages alone to a viewer and a member, who make nothing", () => {
    expect([...offersOf(all, "viewer")]).toEqual(["projects"]);
    expect([...offersOf(all, "member")]).toEqual(["projects"]);
    expect(keysWith(offersOf(all, "member"))).not.toContain("#/new");
    expect(keysWith(offersOf(all, "owner"))).toContain("#/new");
  });

  test("leaves out what a hub that deploys nothing cannot do", () => {
    expect([...offersOf({ deploys: false }, "owner")]).toEqual([
      "new-machine",
      "backup-setup",
      "new-setup",
    ]);
  });
});

describe("projects in search", () => {
  const searched = {
    machines: fleet,
    projects: [
      project("shop"),
      project("shop-admin"),
      project("api", { machine: "edge-9" }),
    ],
  };

  test("are found by name, the one named first, ahead of machines", () => {
    const { groups } = search(searched, "shop", NOW);

    expect(groups[0]?.label).toBe("Projects");
    expect(groups[0]?.hits.map(({ key }) => key)).toEqual([
      "#/projects/edge-7/shop",
      "#/projects/edge-7/shop-admin",
    ]);
  });

  test("are found by the machine they are on", () => {
    const [group] = search(searched, "edge-9", NOW).groups;

    expect(group?.hits.map(({ key }) => key)).toEqual([
      "#/projects/edge-9/api",
    ]);
  });

  test("are offered before anything is typed", () => {
    expect(suggest(searched, NOW).groups.map(({ label }) => label)).toEqual([
      "Projects",
      "Machines",
      "Pages",
    ]);
  });
});

describe("a page only some hubs have", () => {
  test("is found and offered on a hub that has it, and on no other", () => {
    expect(
      keysWith(new Set(["new-machine"])).filter((key) => key === "#/new")
    ).toHaveLength(2);
    expect(keysWith(NO_OFFERS)).not.toContain("#/new");
    expect(keysWith(new Set(["projects"]))).toContain("#/projects");
    expect(keysWith(NO_OFFERS)).not.toContain("#/projects");
  });
});
