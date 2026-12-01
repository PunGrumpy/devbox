import { describe, expect, test } from "bun:test";

import { createRouter, hrefOf, parseRoute } from "@/lib/route";

const fakeWindow = (hash = "") => {
  const listeners = new Map<string, Set<() => void>>();

  const of = (type: string) => {
    const set = listeners.get(type) ?? new Set<() => void>();
    listeners.set(type, set);

    return set;
  };

  const location = { hash };

  return {
    location,
    addEventListener: (type: string, listener: () => void) => {
      of(type).add(listener);
    },
    go: (next: string) => {
      location.hash = next;

      for (const type of ["popstate", "hashchange"]) {
        for (const listener of of(type)) {
          listener();
        }
      }
    },
    removeEventListener: (type: string, listener: () => void) => {
      of(type).delete(listener);
    },
  };
};

describe("route", () => {
  test("a machine's link opens that machine", () => {
    expect(parseRoute(hrefOf({ kind: "machine", name: "edge-7" }))).toEqual({
      kind: "machine",
      name: "edge-7",
    });
  });

  test("a name with characters a URL escapes survives the round trip", () => {
    const route = { kind: "machine", name: "edge 7 #2" } as const;

    expect(parseRoute(hrefOf(route))).toEqual(route);
  });

  test("every page's link reads back as that page", () => {
    for (const route of [
      { kind: "overview" },
      { kind: "machines", state: null },
      { kind: "machines", state: "t3" },
      { kind: "machines", state: "offline" },
      { kind: "agents" },
      { kind: "settings" },
    ] as const) {
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("the overview is the page at the root", () => {
    expect(hrefOf({ kind: "overview" })).toBe("#/");
  });

  test("the old section anchors open their pages", () => {
    expect(parseRoute("#agents")).toEqual({ kind: "agents" });
    expect(parseRoute("#settings")).toEqual({ kind: "settings" });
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
      "#/machines/%E0%A4%A",
      "#machine-edge-7",
      "#/nowhere",
    ]) {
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

    expect(first).toEqual({ kind: "machine", name: "edge-2" });
    expect(router.getRoute()).toBe(first);
  });

  test("going to a machine changes the address, and back and forward are heard", () => {
    const place = fakeWindow();
    const router = createRouter(() => place);
    const heard: unknown[] = [];

    const stop = router.subscribe(() => {
      heard.push(router.getRoute());
    });

    router.navigate({ kind: "machine", name: "edge-3" });
    expect(place.location.hash).toBe("#/machines/edge-3");

    place.go("#/machines/edge-3");
    place.go("#/");
    stop();
    place.go("#/machines/edge-4");

    expect(heard.filter((route, at) => route !== heard[at - 1])).toEqual([
      { kind: "machine", name: "edge-3" },
      { kind: "overview" },
    ]);
  });
});
