import { describe, expect, test } from "bun:test";

import {
  createRouter,
  hrefOf,
  MACHINE_TABS,
  parseRoute,
  scopedTo,
  scopeOf,
  tabAfter,
} from "@/lib/route";
import type { MachineTab, Route, Scope } from "@/lib/route";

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
    expect(hrefOf({ kind: "machine", name: "edge-7", tab: "workspace" })).toBe(
      "#/machines/edge-7/workspace"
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
    expect(parseRoute("#/machines/edge-7/workspace/")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "workspace",
    });
  });

  test("the old address of Setup opens Workspace, which holds what Setup did", () => {
    expect(parseRoute("#/machines/edge-7/setup")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "workspace",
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
      { kind: "api" },
      { kind: "settings" },
      { kind: "activity", status: "all" },
      { kind: "activity", status: "failed" },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("the overview is the page at the root", () => {
    expect(hrefOf({ kind: "overview" })).toBe("#/");
  });

  test("the old section anchor opens its page", () => {
    expect(parseRoute("#settings")).toEqual({ kind: "settings" });
  });

  test("the API page for programs lives at its own address", () => {
    expect(hrefOf({ kind: "api" })).toBe("#/api");
    expect(parseRoute("#api")).toEqual({ kind: "api" });
  });

  test("the old address of the API page now opens the Agents page", () => {
    for (const hash of ["#/agents", "#agents", "#/agents?"]) {
      expect(parseRoute(hash)).toEqual({ kind: "agents", machine: null });
    }
  });

  test("the Agents page keeps its machine in the address, whatever the name holds", () => {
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

  test("an empty or missing machine on the Agents page shows every machine", () => {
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

  test("the Agents page keeps the status it lists in the address, beside its machine", () => {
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
  test("holds no filter when it shows every run", () => {
    expect(hrefOf({ kind: "activity", status: "all" })).toBe("#/activity");
    expect(parseRoute("#/activity")).toEqual({
      kind: "activity",
      status: "all",
    });
  });

  test("holds the status it shows, and reads back the same", () => {
    expect(hrefOf({ kind: "activity", status: "failed" })).toBe(
      "#/activity?status=failed"
    );

    for (const status of ["all", "running", "failed", "ok"] as const) {
      const route = { kind: "activity", status } as const;

      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("a status it does not know, or none, shows every status", () => {
    for (const hash of [
      "#/activity?status=paused",
      "#/activity?status=",
      "#/activity?status=FAILED",
      "#/activity?",
      "#/activity?state=failed",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "activity", status: "all" });
    }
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
      status: "ok",
    });
  });

  test("anything that only starts like it is another page", () => {
    for (const hash of ["#/activity/edge-9", "#/activityx", "#/activities"]) {
      expect(parseRoute(hash)).toEqual({ kind: "overview" });
    }
  });
});

describe("what a page is about", () => {
  test.each([
    [{ kind: "overview" }, { of: "fleet" }],
    [{ kind: "machines", state: null }, { of: "fleet" }],
    [{ kind: "machines", state: "offline" }, { of: "fleet" }],
    [{ kind: "activity", status: "failed" }, { of: "fleet" }],
    [{ kind: "agents", machine: null }, { of: "fleet" }],
    [
      { kind: "agents", machine: "edge-7" },
      { name: "edge-7", of: "machine" },
    ],
    [
      { kind: "machine", name: "build-2", tab: "workspace" },
      { name: "build-2", of: "machine" },
    ],
    [{ kind: "api" }, { of: "hub" }],
    [{ kind: "settings" }, { of: "hub" }],
  ] as const satisfies readonly (readonly [Route, Scope])[])(
    "%o is about %o",
    (route, scope) => {
      expect(scopeOf(route)).toEqual(scope);
    }
  );
});

describe("the same page for another machine", () => {
  test.each([
    [
      { kind: "overview" },
      { kind: "machine", name: "edge-7", tab: "overview" },
    ],
    [
      { kind: "machines", state: null },
      { kind: "machine", name: "edge-7", tab: "overview" },
    ],
    [
      { kind: "machines", state: "offline" },
      { kind: "machine", name: "edge-7", tab: "overview" },
    ],
    [
      { kind: "machine", name: "build-2", tab: "workspace" },
      { kind: "machine", name: "edge-7", tab: "workspace" },
    ],
    [
      { kind: "machine", name: "build-2", tab: "activity" },
      { kind: "machine", name: "edge-7", tab: "activity" },
    ],
    [
      { kind: "activity", status: "failed" },
      { kind: "machine", name: "edge-7", tab: "activity" },
    ],
    [
      { kind: "agents", machine: null },
      { kind: "agents", machine: "edge-7" },
    ],
    [
      { kind: "agents", machine: "build-2" },
      { kind: "agents", machine: "edge-7" },
    ],
    [
      { kind: "agents", machine: null, status: "blocked" },
      { kind: "agents", machine: "edge-7", status: "blocked" },
    ],
    [{ kind: "api" }, { kind: "api" }],
    [{ kind: "settings" }, { kind: "settings" }],
  ] as const satisfies readonly (readonly [Route, Route])[])(
    "%o for edge-7 is %o",
    (route, to) => {
      expect(scopedTo(route, "edge-7")).toEqual(to);
    }
  );

  test.each([
    [
      { kind: "machine", name: "build-2", tab: "overview" },
      { kind: "overview" },
    ],
    [
      { kind: "machine", name: "build-2", tab: "activity" },
      { kind: "activity", status: "all" },
    ],
    [
      { kind: "machine", name: "build-2", tab: "workspace" },
      { kind: "machines", state: null },
    ],
    [
      { kind: "agents", machine: "build-2" },
      { kind: "agents", machine: null },
    ],
    [
      { kind: "agents", machine: null },
      { kind: "agents", machine: null },
    ],
    [
      { kind: "agents", machine: "build-2", status: "working" },
      { kind: "agents", machine: null, status: "working" },
    ],
    [{ kind: "overview" }, { kind: "overview" }],
    [
      { kind: "machines", state: "online" },
      { kind: "machines", state: "online" },
    ],
    [
      { kind: "activity", status: "running" },
      { kind: "activity", status: "running" },
    ],
    [{ kind: "api" }, { kind: "api" }],
    [{ kind: "settings" }, { kind: "settings" }],
  ] as const satisfies readonly (readonly [Route, Route])[])(
    "%o for every machine is %o",
    (route, to) => {
      expect(scopedTo(route, null)).toEqual(to);
    }
  );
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

  test("back and forward move between a machine's tabs", () => {
    const place = fakeWindow("#/machines/edge-3");
    const router = createRouter(() => place);
    const heard: Route[] = [];

    router.subscribe(() => {
      heard.push(router.getRoute());
    });

    for (const hash of [
      "#/machines/edge-3/workspace",
      "#/machines/edge-3/activity",
      "#/machines/edge-3/workspace",
      "#/machines/edge-3",
    ]) {
      place.go(hash);
    }

    expect(
      heard.flatMap((route, at) =>
        route === heard[at - 1] || route.kind !== "machine" ? [] : [route.tab]
      )
    ).toEqual(["workspace", "activity", "workspace", "overview"]);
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
      tab = tabAfter(key, tab) ?? tab;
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
      ["#/machines/edge-9/workspace/", "#/machines/edge-9/workspace"],
      ["#/machines/edge-9/setup", "#/machines/edge-9/workspace"],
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

    router.navigate({ kind: "machine", name: "edge-9", tab: "workspace" });

    expect(place.history()).toEqual([
      "#/machines/edge-9",
      "#/machines/edge-9/workspace",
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
    expect(tabAfter("ArrowRight", "overview")).toBe("services");
    expect(tabAfter("ArrowRight", "logs")).toBe("workspace");
    expect(tabAfter("ArrowRight", "activity")).toBe("overview");
    expect(tabAfter("ArrowLeft", "overview")).toBe("activity");
    expect(tabAfter("ArrowLeft", "activity")).toBe("workspace");
  });

  test("Home and End go to the first and the last tab", () => {
    expect(tabAfter("Home", "activity")).toBe("overview");
    expect(tabAfter("End", "overview")).toBe("activity");
  });

  test("any other key leaves the tab where it is", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " ", "a"]) {
      expect(tabAfter(key, "workspace")).toBeNull();
    }
  });
});
