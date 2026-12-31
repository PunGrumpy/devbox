import { describe, expect, test } from "bun:test";

import { ENTRY_IDS, MARKET_SHOWS } from "@/lib/market-ids";
import {
  createRouter,
  hrefOf,
  MACHINE_TABS,
  parseRoute,
  SETTINGS_SECTIONS,
} from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { tabAfter } from "@/lib/tab-keys";
import { ACTIVITY_SHOWS } from "@/lib/timeline";

const fakeWindow = (hash = "") => {
  const listeners = new Map<string, Set<() => void>>();
  const entries = [hash];
  let at = 0;

  const of = (type: string) => {
    const set = listeners.get(type) ?? new Set<() => void>();
    listeners.set(type, set);

    return set;
  };

  const tell = () => {
    for (const type of ["popstate", "hashchange"]) {
      for (const listener of of(type)) {
        listener();
      }
    }
  };

  const location = {
    get hash() {
      return entries[at] ?? "";
    },
    set hash(next: string) {
      entries.splice(at + 1, entries.length, next);
      at += 1;
      tell();
    },
    replace: (next: string) => {
      entries[at] = next;
      tell();
    },
  };

  return {
    location,
    addEventListener: (type: string, listener: () => void) => {
      of(type).add(listener);
    },
    back: () => {
      at = Math.max(0, at - 1);
      tell();
    },
    go: (next: string) => {
      location.hash = next;
    },
    history: () => entries.slice(0, at + 1),
    removeEventListener: (type: string, listener: () => void) => {
      of(type).delete(listener);
    },
  };
};

describe("route", () => {
  test("a project's link names its machine too, and survives the round trip", () => {
    const route = {
      kind: "project",
      machine: "lab/7",
      name: "shop",
      tab: "overview",
    } as const;

    expect(hrefOf(route)).toBe("#/projects/lab%2F7/shop");
    expect(parseRoute(hrefOf(route))).toEqual(route);
  });

  test("a new project and a project's change each have a page of their own", () => {
    const of = { machine: "lab/7", name: "shop" };

    expect(hrefOf({ kind: "project-form", of: null })).toBe("#/projects/new");
    expect(hrefOf({ kind: "project-form", of })).toBe(
      "#/projects/lab%2F7/shop/change"
    );

    for (const route of [
      { kind: "project-form", of: null },
      { kind: "project-form", of },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }

    expect(parseRoute("#/projects/new/change")).toEqual({
      kind: "project",
      machine: "new",
      name: "change",
      tab: "overview",
    });
  });

  test("a project's tabs each have an address, and Logs names the release it reads", () => {
    const of = { kind: "project", machine: "edge-7", name: "shop" } as const;

    expect(hrefOf({ ...of, tab: "settings" })).toBe(
      "#/projects/edge-7/shop/settings"
    );
    expect(hrefOf({ ...of, release: "3", tab: "logs" })).toBe(
      "#/projects/edge-7/shop/logs?release=3"
    );

    for (const route of [
      { ...of, tab: "releases" },
      { ...of, tab: "logs" },
      { ...of, release: "3", tab: "logs" },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }

    expect(parseRoute("#/projects/edge-7/shop/nope")).toEqual({
      ...of,
      tab: "overview",
    });
    expect(parseRoute("#/projects/edge-7/shop/data?release=3")).toEqual({
      ...of,
      tab: "data",
    });
  });

  test("an address with only a machine or a project opens the list of projects", () => {
    for (const hash of ["#/projects", "#/projects/", "#/projects/shop"]) {
      expect(parseRoute(hash)).toEqual({ kind: "projects" });
    }
  });

  test("a list of projects in no state the page knows lists them all", () => {
    expect(parseRoute("#/projects?state=look")).toEqual({
      kind: "projects",
      state: "look",
    });
    expect(parseRoute("#/projects?state=nope")).toEqual({ kind: "projects" });
    expect(hrefOf({ kind: "projects", state: "live" })).toBe(
      "#/projects?state=live"
    );
  });

  test("a machine's link opens that machine on its Overview", () => {
    expect(hrefOf({ kind: "machine", name: "edge-7", tab: "overview" })).toBe(
      "#/machines/edge-7"
    );
    expect(parseRoute("#/machines/edge-7")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "overview",
    });
  });

  test("each other tab of a machine has its own link", () => {
    expect(hrefOf({ kind: "machine", name: "edge-7", tab: "users" })).toBe(
      "#/machines/edge-7/users"
    );
    expect(hrefOf({ kind: "machine", name: "edge-7", tab: "activity" })).toBe(
      "#/machines/edge-7/activity"
    );
  });

  test("a name with characters a URL escapes survives the round trip on every tab", () => {
    for (const name of ["edge 7 #2", "lab/edge-7", "setup", "edge-7/setup"]) {
      for (const tab of MACHINE_TABS) {
        const route = { kind: "machine", name, tab } as const;

        expect(parseRoute(hrefOf(route))).toEqual(route);
      }
    }
  });

  test("a tab the page does not know opens the machine's Overview", () => {
    for (const hash of [
      "#/machines/edge-7/",
      "#/machines/edge-7/terminal",
      "#/machines/edge-7/Setup",
      "#/machines/edge-7//setup",
      "#/machines/edge-7/setup/more",
    ]) {
      expect(parseRoute(hash)).toEqual({
        kind: "machine",
        name: "edge-7",
        tab: "overview",
      });
    }
  });

  test("a trailing slash opens the same tab", () => {
    expect(parseRoute("#/machines/edge-7/users/")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "users",
    });
  });

  test("the old addresses of Setup and Workspace open Users, which holds what they did", () => {
    for (const former of ["setup", "workspace"]) {
      expect(parseRoute(`#/machines/edge-7/${former}`)).toEqual({
        kind: "machine",
        name: "edge-7",
        tab: "users",
      });
    }
  });

  test("Users carries the user it shows in its address, and no other tab does", () => {
    const users = {
      kind: "machine",
      name: "edge-7",
      tab: "users",
      user: "x&y=z #1",
    } as const;

    expect(hrefOf(users)).toBe("#/machines/edge-7/users?user=x%26y%3Dz+%231");
    expect(parseRoute(hrefOf(users))).toEqual(users);
    expect(parseRoute("#/machines/edge-7/workspace?user=mint")).toEqual({
      ...users,
      user: "mint",
    });

    for (const hash of [
      "#/machines/edge-7/users?user=",
      "#/machines/edge-7/users?unit=mint",
    ]) {
      expect(parseRoute(hash)).toEqual({
        kind: "machine",
        name: "edge-7",
        tab: "users",
      });
    }

    expect(parseRoute("#/machines/edge-7/logs?user=mint")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "logs",
    });
  });

  test("Logs carries the service it reads in its address, and no other tab does", () => {
    const logs = {
      kind: "machine",
      name: "edge-7",
      tab: "logs",
      unit: "user@1000.service",
    } as const;

    expect(hrefOf(logs)).toBe(
      "#/machines/edge-7/logs?unit=user%401000.service"
    );
    expect(parseRoute(hrefOf(logs))).toEqual(logs);
    expect(parseRoute("#/machines/edge-7/logs")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "logs",
    });
    expect(parseRoute("#/machines/edge-7/logs?unit=")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "logs",
    });
    expect(
      hrefOf({
        kind: "machine",
        name: "edge-7",
        tab: "services",
        unit: "ssh.service",
      })
    ).toBe("#/machines/edge-7/services");
  });

  test("every page's link reads back as that page", () => {
    for (const route of [
      { kind: "overview" },
      { kind: "machines", state: null },
      { kind: "machines", state: "online" },
      { kind: "machines", state: "offline" },
      { kind: "agents", machine: null },
      { kind: "agents", machine: "edge-7" },
      { kind: "marketplace" },
      ...MARKET_SHOWS.flatMap(({ key: show }) =>
        show === "all" ? [] : [{ kind: "marketplace", show } as const]
      ),
      ...ENTRY_IDS.map((entry) => ({ entry, kind: "marketplace" }) as const),
      { kind: "backups" },
      { kind: "backup-setup" },
      { kind: "backup-setup", machine: "lab/7" },
      { kind: "setups" },
      { kind: "setup-form" },
      { kind: "setup-form", machines: ["lab/7", "edge 9"] },
      { id: "4a1f0c9e27b3", kind: "setup" },
      { id: "4a1f0c9e27b3", kind: "setup", part: "changes" },
      { id: "4a1f0c9e27b3", kind: "setup", part: "join" },
      {
        id: "4a1f0c9e27b3",
        kind: "setup",
        machine: "edge 9",
        part: "join",
      },
      { id: "4a1f0c9e27b3", kind: "setup", part: "sign-in" },
      {
        id: "4a1f0c9e27b3",
        kind: "setup",
        machine: "lab/7",
        part: "sign-in",
      },
      { kind: "domains" },
      { kind: "releases" },
      { kind: "releases", state: "failed" },
      { kind: "topology" },
      {
        kind: "topology",
        pick: { kind: "machine", machine: "lab/7", name: "lab/7" },
      },
      {
        kind: "topology",
        pick: { kind: "service", machine: "lab/7", name: "a b.service" },
      },
      { kind: "topology", pick: { kind: "internet" } },
      { kind: "topology", pick: { kind: "tailscale" } },
      { kind: "dotfiles" },
      { kind: "dotfiles", set: "devbox" },
      { kind: "dotfiles", set: "new" },
      { kind: "dotfiles", set: "4a1f0c9e27b3" },
      { file: ".config/a b?.toml", kind: "dotfiles", set: "4a1f0c9e27b3" },
      { kind: "dotfiles", part: "use", set: "4a1f0c9e27b3", version: 12 },
      {
        kind: "dotfiles",
        part: "changes",
        set: "4a1f0c9e27b3",
        since: 11,
        version: 12,
      },
      { kind: "activity", show: "all" },
      { kind: "activity", show: "setup" },
      { kind: "activity", show: "failed" },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("an address that names nothing the map has opens the whole map", () => {
    for (const hash of [
      "#/topology/",
      "#/topology/ghost/edge-7/shop",
      "#/topology/project/edge-7",
      "#/topology/project",
      "#/topology/machine/",
      "#/topology/internet/edge-7",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "topology" });
    }
  });

  test("an address with a version nobody saves names none", () => {
    for (const version of ["0", "-1", "1.5", "newest", "12345678", ""]) {
      expect(
        parseRoute(`#/setups/4a1f0c9e27b3/files/use?version=${version}`)
      ).toEqual({ kind: "dotfiles", part: "use", set: "4a1f0c9e27b3" });
    }
  });

  test("an address of Dotfiles or of Copy a setup opens what holds it now", () => {
    for (const [former, now] of [
      ["#/dotfiles/devbox", "#/setups/devbox/files"],
      ["#/dotfiles/new", "#/setups/new/files"],
      [
        "#/dotfiles/4a1f0c9e27b3?file=.zshrc",
        "#/setups/4a1f0c9e27b3/files?file=.zshrc",
      ],
      [
        "#/dotfiles/4a1f0c9e27b3/use?version=12",
        "#/setups/4a1f0c9e27b3/files/use?version=12",
      ],
      [
        "#/dotfiles/4a1f0c9e27b3/changes?since=11&version=12",
        "#/setups/4a1f0c9e27b3/files/changes?since=11&version=12",
      ],
      ["#/copy", "#/setups/new"],
      [
        "#/copy?from=edge-7&to=edge+9",
        "#/setups/new?machine=edge-7&machine=edge+9",
      ],
      ["#/copy?from=edge-7&to=edge-7", "#/setups/new?machine=edge-7"],
      ["#/copy?to=lab%2F7", "#/setups/new?machine=lab%2F7"],
    ] as const) {
      expect(hrefOf(parseRoute(former))).toBe(now);
    }
  });

  test("the overview is the page at the root", () => {
    expect(hrefOf({ kind: "overview" })).toBe("#/");
  });

  test("an address the Marketplace had as Integrations opens what it named", () => {
    for (const hash of [
      "#/api",
      "#api",
      "#/integrations",
      "#integrations",
      "#/integrations/",
      "#/integrations/later",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "marketplace" });
    }

    for (const entry of [
      "cloudflare",
      "discord",
      "mcp",
      "ntfy",
      "slack",
      "webhook",
    ] as const) {
      expect(parseRoute(`#/integrations/${entry}`)).toEqual({
        entry,
        kind: "marketplace",
      });
    }
  });

  test("a Marketplace address that names nothing opens the whole of it", () => {
    for (const hash of [
      "#/marketplace/",
      "#/marketplace/later",
      "#/marketplace/all",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "marketplace" });
    }
  });

  test("Settings opens at Profile, and at Profile for a part it does not have", () => {
    for (const hash of [
      "#/settings",
      "#settings",
      "#/settings/",
      "#/settings/ghost",
    ]) {
      expect(parseRoute(hash)).toEqual({
        kind: "settings",
        section: "profile",
      });
    }
  });

  test("every part of Settings has an address that reads back as it", () => {
    for (const section of SETTINGS_SECTIONS) {
      const route = { kind: "settings", section } as const;

      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("the old address of the API page now opens the Factory page", () => {
    for (const hash of ["#/agents", "#agents", "#/agents?"]) {
      expect(parseRoute(hash)).toEqual({ kind: "agents", machine: null });
    }
  });

  test("the Factory page keeps its machine in the address, whatever the name holds", () => {
    for (const machine of [
      "edge 7 #2",
      "lab/edge-7",
      "a&machine=b",
      "édge?x=1",
    ]) {
      const route = { kind: "agents", machine } as const;

      expect(parseRoute(hrefOf(route))).toEqual(route);
    }

    expect(hrefOf({ kind: "agents", machine: "edge-7" })).toBe(
      "#/agents?machine=edge-7"
    );
  });

  test("an empty or missing machine on the Factory page shows every machine", () => {
    for (const hash of [
      "#/agents?machine=",
      "#/agents?machine",
      "#/agents?status=",
      "#/agents?status=asleep",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "agents", machine: null });
    }

    expect(parseRoute("#/agents?machine=%E0%A4%A").kind).toBe("agents");
  });

  test("the Factory page keeps the status it lists in the address, beside its machine", () => {
    for (const route of [
      { kind: "agents", machine: null, status: "blocked" },
      { kind: "agents", machine: "edge-7", status: "working" },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }

    expect(
      hrefOf({ kind: "agents", machine: "edge-7", status: "blocked" })
    ).toBe("#/agents?machine=edge-7&status=blocked");
    expect(parseRoute("#/agents?status=failed")).toEqual({
      kind: "agents",
      machine: null,
      status: "failed",
    });
  });

  test("the Machines page keeps Needs a look in the address", () => {
    const route = { kind: "machines", state: "look" } as const;

    expect(hrefOf(route)).toBe("#/machines?state=look");
    expect(parseRoute(hrefOf(route))).toEqual(route);
  });

  test("an address saved when T3 Code had a state of its own lists the online machines", () => {
    expect(parseRoute("#/machines?state=t3")).toEqual({
      kind: "machines",
      state: "online",
    });
  });

  test("a state the hub does not know lists every machine", () => {
    expect(parseRoute("#/machines?state=asleep")).toEqual({
      kind: "machines",
      state: null,
    });
  });

  test("anything else shows the overview", () => {
    for (const hash of [
      "",
      "#",
      "#/",
      "#/machines/",
      "#/machines//setup",
      "#/machines/%E0%A4%A",
      "#machine-edge-7",
      "#/nowhere",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "overview" });
    }
  });
});

describe("the Activity page's address", () => {
  test("holds no filter when it shows everything", () => {
    expect(hrefOf({ kind: "activity", show: "all" })).toBe("#/activity");
    expect(parseRoute("#/activity")).toEqual({ kind: "activity", show: "all" });
  });

  test("holds what it shows, and reads back the same", () => {
    expect(
      ACTIVITY_SHOWS.map((show) => hrefOf({ kind: "activity", show }))
    ).toEqual([
      "#/activity",
      "#/activity?show=setup",
      "#/activity?show=failed",
    ]);

    for (const show of ACTIVITY_SHOWS) {
      const route = { kind: "activity", show } as const;

      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("a filter it does not know, or none, shows everything", () => {
    for (const hash of [
      "#/activity?show=paused",
      "#/activity?show=",
      "#/activity?show=FAILED",
      "#/activity?status=paused",
      "#/activity?",
      "#/activity?state=failed",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "activity", show: "all" });
    }
  });

  test.each([
    ["#/activity/record", "all"],
    ["#/activity?status=failed", "failed"],
    ["#/activity?status=ok", "setup"],
    ["#/activity?status=running", "setup"],
  ] as const)("the former address %s shows %s", (hash, show) => {
    expect(parseRoute(hash)).toEqual({ show, kind: "activity" });
  });

  test("an old address that names a machine opens that machine's Activity tab, whatever its status", () => {
    for (const hash of [
      "#/activity?machine=build-2",
      "#/activity?machine=build-2&status=failed",
      "#/activity?status=running&machine=build-2",
    ]) {
      expect(parseRoute(hash)).toEqual({
        kind: "machine",
        name: "build-2",
        tab: "activity",
      });
    }
  });

  test("an empty machine shows every machine", () => {
    expect(parseRoute("#/activity?machine=&status=ok")).toEqual({
      kind: "activity",
      show: "setup",
    });
  });

  test("anything that only starts like it is another page", () => {
    for (const hash of ["#/activity/edge-9", "#/activityx", "#/activities"]) {
      expect(parseRoute(hash)).toEqual({ kind: "overview" });
    }
  });
});

describe("router", () => {
  test("starts on the overview before the browser is known", () => {
    expect(createRouter(fakeWindow).getServerRoute()).toEqual({
      kind: "overview",
    });
  });

  test("reads the route from the address and keeps it until the address changes", () => {
    const place = fakeWindow("#/machines/edge-2");
    const router = createRouter(() => place);
    const first = router.getRoute();

    expect(first).toEqual({ kind: "machine", name: "edge-2", tab: "overview" });
    expect(router.getRoute()).toBe(first);
  });

  test("going to a machine changes the address, and back and forward are heard", () => {
    const place = fakeWindow();
    const router = createRouter(() => place);
    const heard: Route[] = [];

    const stop = router.subscribe(() => {
      heard.push(router.getRoute());
    });

    router.navigate({ kind: "machine", name: "edge-3", tab: "overview" });
    expect(place.location.hash).toBe("#/machines/edge-3");

    place.go("#/machines/edge-3");
    place.go("#/");
    stop();
    place.go("#/machines/edge-4");

    expect(heard.filter((route, at) => route !== heard[at - 1])).toEqual([
      { kind: "machine", name: "edge-3", tab: "overview" },
      { kind: "overview" },
    ]);
  });

  test("remembers the page Settings was opened from, whatever part of it is shown", () => {
    const place = fakeWindow("#/machines/edge-3/logs");
    const router = createRouter(() => place);
    const from = router.getRoute();

    for (const section of SETTINGS_SECTIONS) {
      router.navigate({ kind: "settings", section });
      router.getRoute();
    }

    expect(router.getOutside()).toEqual(from);
  });

  test("Settings opened by its address leads back to Home", () => {
    const router = createRouter(() => fakeWindow("#/settings/people"));

    router.getRoute();

    expect(router.getOutside()).toEqual({ kind: "overview" });
  });

  test("back and forward move between a machine's tabs", () => {
    const place = fakeWindow("#/machines/edge-3");
    const router = createRouter(() => place);
    const heard: Route[] = [];

    router.subscribe(() => {
      heard.push(router.getRoute());
    });

    for (const hash of [
      "#/machines/edge-3/users",
      "#/machines/edge-3/activity",
      "#/machines/edge-3/users",
      "#/machines/edge-3",
    ]) {
      place.go(hash);
    }

    expect(
      heard.flatMap((route, at) =>
        route === heard[at - 1] || route.kind !== "machine" ? [] : [route.tab]
      )
    ).toEqual(["users", "activity", "users", "overview"]);
  });
  test("a tab chosen by key takes the place of the last one, so Back leaves the machine", () => {
    const place = fakeWindow("#/machines");
    const router = createRouter(() => place);
    const heard: string[] = [];

    router.subscribe(() => {
      const route = router.getRoute();

      heard.push(route.kind === "machine" ? route.tab : route.kind);
    });

    place.go(hrefOf({ kind: "machine", name: "edge-9", tab: "overview" }));
    let tab: MachineTab = "overview";

    for (const key of [
      "ArrowRight",
      "ArrowRight",
      "ArrowLeft",
      "End",
      "Home",
      "ArrowLeft",
    ]) {
      tab = tabAfter(key, tab, MACHINE_TABS) ?? tab;
      router.navigate(
        { kind: "machine", name: "edge-9", tab },
        { replace: true }
      );
    }

    expect(place.history()).toEqual([
      "#/machines",
      "#/machines/edge-9/activity",
    ]);
    expect(heard.at(-1)).toBe("activity");

    place.back();

    expect(router.getRoute()).toEqual({ kind: "machines", state: null });
  });

  test("an address for a tab the page does not know becomes the machine's own, in place", () => {
    for (const [hash, tidy] of [
      ["#/machines/edge-9/users/", "#/machines/edge-9/users"],
      ["#/machines/edge-9/setup", "#/machines/edge-9/users"],
      ["#/machines/edge-9/workspace", "#/machines/edge-9/users"],
      ["#/machines/edge-9/bogus", "#/machines/edge-9"],
      ["#/machines/edge-9/Setup", "#/machines/edge-9"],
      ["#/machines/edge-9//setup", "#/machines/edge-9"],
    ] as const) {
      const place = fakeWindow("#/machines");
      const router = createRouter(() => place);

      place.go(hash);
      router.tidy(router.getRoute());

      expect(place.history()).toEqual(["#/machines", tidy]);
    }
  });

  test("an old Activity address that names a machine becomes that machine's Activity tab, in place", () => {
    for (const hash of [
      "#/activity?machine=edge-9",
      "#/activity?machine=edge-9&status=failed",
    ]) {
      const place = fakeWindow("#/machines");
      const router = createRouter(() => place);

      place.go(hash);
      router.tidy(router.getRoute());

      expect(place.history()).toEqual([
        "#/machines",
        "#/machines/edge-9/activity",
      ]);
    }
  });

  test("an address that already says what the page shows stays as it is", () => {
    for (const hash of [
      "#/machines/edge-9/activity",
      "#/machines/50%25%20%23x%3Fy%20z",
      "#agents",
      "#/nowhere",
    ]) {
      const place = fakeWindow(hash);
      const router = createRouter(() => place);
      let heard = 0;

      router.subscribe(() => {
        heard += 1;
      });
      router.tidy(router.getRoute());

      expect([place.history(), heard]).toEqual([[hash], 0]);
    }
  });

  test("a tab chosen by click adds to history, so Back returns to the tab before", () => {
    const place = fakeWindow("#/machines/edge-9");
    const router = createRouter(() => place);

    router.navigate({ kind: "machine", name: "edge-9", tab: "users" });

    expect(place.history()).toEqual([
      "#/machines/edge-9",
      "#/machines/edge-9/users",
    ]);

    place.back();

    expect(router.getRoute()).toEqual({
      kind: "machine",
      name: "edge-9",
      tab: "overview",
    });
  });
});

describe("the tabs of a machine", () => {
  test("Left and Right move to the tab beside, and wrap around", () => {
    expect(tabAfter("ArrowRight", "overview", MACHINE_TABS)).toBe("users");
    expect(tabAfter("ArrowRight", "logs", MACHINE_TABS)).toBe("activity");
    expect(tabAfter("ArrowRight", "activity", MACHINE_TABS)).toBe("overview");
    expect(tabAfter("ArrowLeft", "overview", MACHINE_TABS)).toBe("activity");
    expect(tabAfter("ArrowLeft", "activity", MACHINE_TABS)).toBe("logs");
  });

  test("Home and End go to the first and the last tab", () => {
    expect(tabAfter("Home", "activity", MACHINE_TABS)).toBe("overview");
    expect(tabAfter("End", "overview", MACHINE_TABS)).toBe("activity");
  });

  test("any other key leaves the tab where it is", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " ", "a"]) {
      expect(tabAfter(key, "users", MACHINE_TABS)).toBeNull();
    }
  });
});
