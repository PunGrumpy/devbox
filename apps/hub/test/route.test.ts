import { describe, expect, test } from "bun:test";

import { createRouter, hrefOf, parseRoute, tabAfter } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";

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
    expect(hrefOf({ kind: "machine", name: "edge-7", tab: "setup" })).toBe(
      "#/machines/edge-7/setup"
    );
    expect(hrefOf({ kind: "machine", name: "edge-7", tab: "activity" })).toBe(
      "#/machines/edge-7/activity"
    );
  });

  test("a name with characters a URL escapes survives the round trip on every tab", () => {
    for (const name of ["edge 7 #2", "lab/edge-7", "setup", "edge-7/setup"]) {
      for (const tab of ["overview", "setup", "activity"] as const) {
        const route = { kind: "machine", name, tab } as const;

        expect(parseRoute(hrefOf(route))).toEqual(route);
      }
    }
  });

  test("a tab the page does not know opens the machine's Overview", () => {
    for (const hash of [
      "#/machines/edge-7/",
      "#/machines/edge-7/logs",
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
    expect(parseRoute("#/machines/edge-7/setup/")).toEqual({
      kind: "machine",
      name: "edge-7",
      tab: "setup",
    });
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
      { kind: "activity", machine: null, status: "all" },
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
      "#/agents?status=failed",
    ]) {
      expect(parseRoute(hash)).toEqual({ kind: "agents", machine: null });
    }

    expect(parseRoute("#/agents?machine=%E0%A4%A").kind).toBe("agents");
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
    expect(hrefOf({ kind: "activity", machine: null, status: "all" })).toBe(
      "#/activity"
    );
    expect(parseRoute("#/activity")).toEqual({
      kind: "activity",
      machine: null,
      status: "all",
    });
  });

  test("holds each filter it shows, and reads back the same", () => {
    expect(
      hrefOf({ kind: "activity", machine: "edge-9", status: "failed" })
    ).toBe("#/activity?machine=edge-9&status=failed");

    for (const machine of [null, "edge-9", "edge 7 #2", "lab/edge-7&x=1"]) {
      for (const status of ["all", "running", "failed", "ok"] as const) {
        const route = { kind: "activity", machine, status } as const;

        expect(parseRoute(hrefOf(route))).toEqual(route);
      }
    }
  });

  test("reads its filters in any order", () => {
    expect(parseRoute("#/activity?status=running&machine=edge-9")).toEqual({
      kind: "activity",
      machine: "edge-9",
      status: "running",
    });
  });

  test("a status it does not know, or none, shows every status", () => {
    for (const hash of [
      "#/activity?status=paused",
      "#/activity?status=",
      "#/activity?status=FAILED",
      "#/activity?",
      "#/activity?state=failed",
    ]) {
      expect(parseRoute(hash)).toEqual({
        kind: "activity",
        machine: null,
        status: "all",
      });
    }
  });

  test("an empty machine shows every machine, and a badly escaped one still opens the page", () => {
    expect(parseRoute("#/activity?machine=&status=ok")).toEqual({
      kind: "activity",
      machine: null,
      status: "ok",
    });
    expect(parseRoute("#/activity?machine=%E0%A4%A&status=ok")).toMatchObject({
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
      "#/machines/edge-3/setup",
      "#/machines/edge-3/activity",
      "#/machines/edge-3/setup",
      "#/machines/edge-3",
    ]) {
      place.go(hash);
    }

    expect(
      heard.flatMap((route, at) =>
        route === heard[at - 1] || route.kind !== "machine" ? [] : [route.tab]
      )
    ).toEqual(["setup", "activity", "setup", "overview"]);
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
      ["#/machines/edge-9/setup/", "#/machines/edge-9/setup"],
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

    router.navigate({ kind: "machine", name: "edge-9", tab: "setup" });

    expect(place.history()).toEqual([
      "#/machines/edge-9",
      "#/machines/edge-9/setup",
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
    expect(tabAfter("ArrowRight", "overview")).toBe("setup");
    expect(tabAfter("ArrowRight", "setup")).toBe("activity");
    expect(tabAfter("ArrowRight", "activity")).toBe("overview");
    expect(tabAfter("ArrowLeft", "overview")).toBe("activity");
    expect(tabAfter("ArrowLeft", "activity")).toBe("setup");
  });

  test("Home and End go to the first and the last tab", () => {
    expect(tabAfter("Home", "activity")).toBe("overview");
    expect(tabAfter("End", "overview")).toBe("activity");
  });

  test("any other key leaves the tab where it is", () => {
    for (const key of ["ArrowDown", "ArrowUp", "Enter", " ", "a"]) {
      expect(tabAfter(key, "setup")).toBeNull();
    }
  });
});
