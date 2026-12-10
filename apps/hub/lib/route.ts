import { RUN_FILTERS } from "@/lib/activity";
import type { ActivityFilter } from "@/lib/activity";
import { STATES } from "@/lib/machines";
import type { MachineState } from "@/lib/machines";

/** The tabs of a machine's page, in the order they show. */
export const MACHINE_TABS = [
  "overview",
  "services",
  "processes",
  "network",
  "updates",
  "logs",
  "workspace",
  "activity",
] as const;

export type MachineTab = (typeof MACHINE_TABS)[number];

const FORMER_TABS = new Map<string, MachineTab>([["setup", "workspace"]]);

export type Route =
  | ({ kind: "activity" } & ActivityFilter)
  | { kind: "agents"; machine: string | null }
  | { kind: "api" }
  | {
      kind: "machine";
      name: string;
      tab: MachineTab;
      /** The unit whose journal Logs reads, which only the Logs tab carries. */
      unit?: string;
    }
  | { kind: "machines"; state: MachineState | null }
  | { kind: "overview" }
  | { kind: "settings" };

const OVERVIEW: Route = { kind: "overview" };
const MACHINES = "machines";
const MACHINE = `${MACHINES}/`;
const STATE = `${MACHINES}?state=`;
const ACTIVITY = "activity";
const AGENTS = "agents";

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
};

const stateOf = (text: string) => {
  const named = text === "t3" ? "online" : text;

  return STATES.find((state) => state === named) ?? null;
};

const tabOf = (text: string) => {
  const bare = text.endsWith("/") ? text.slice(0, -1) : text;

  return (
    MACHINE_TABS.find((tab) => tab === bare) ??
    FORMER_TABS.get(bare) ??
    "overview"
  );
};

const machineOf = (rest: string) => {
  const cut = rest.indexOf("/");
  const name = decoded(cut === -1 ? rest : rest.slice(0, cut));

  if (name === "") {
    return OVERVIEW;
  }

  const after = cut === -1 ? "" : rest.slice(cut + 1);
  const ask = after.indexOf("?");
  const tab = tabOf(ask === -1 ? after : after.slice(0, ask));

  const unit =
    tab === "logs" && ask !== -1
      ? (new URLSearchParams(after.slice(ask + 1)).get("unit") ?? "")
      : "";

  const route: Extract<Route, { kind: "machine" }> = {
    kind: "machine",
    name,
    tab,
  };

  if (unit !== "") {
    route.unit = unit;
  }

  return route;
};

const activityOf = (query: string) => {
  const params = new URLSearchParams(query);
  const machine = params.get("machine") ?? "";

  if (machine !== "") {
    return { kind: "machine", name: machine, tab: "activity" } satisfies Route;
  }

  return {
    kind: "activity",
    status: RUN_FILTERS.find((each) => each === params.get("status")) ?? "all",
  } satisfies Route;
};

const agentsOf = (query: string) => {
  const machine = new URLSearchParams(query).get("machine") ?? "";

  return {
    kind: "agents",
    machine: machine === "" ? null : machine,
  } satisfies Route;
};

const parsePath = (path: string) => {
  if (path === ACTIVITY || path.startsWith(`${ACTIVITY}?`)) {
    return activityOf(path.slice(ACTIVITY.length));
  }

  if (path === AGENTS || path.startsWith(`${AGENTS}?`)) {
    return agentsOf(path.slice(AGENTS.length));
  }

  if (path === "api" || path === "settings") {
    return { kind: path } satisfies Route;
  }

  if (path === MACHINES) {
    return { kind: "machines", state: null } satisfies Route;
  }

  if (path.startsWith(STATE)) {
    return {
      kind: "machines",
      state: stateOf(path.slice(STATE.length)),
    } satisfies Route;
  }

  return path.startsWith(MACHINE)
    ? machineOf(path.slice(MACHINE.length))
    : OVERVIEW;
};

export const parseRoute = (hash: string) =>
  parsePath(hash.replace(/^#\/?/u, ""));

const pathOf = (route: Route) => {
  switch (route.kind) {
    case "activity": {
      return route.status === "all"
        ? ACTIVITY
        : `${ACTIVITY}?${new URLSearchParams({ status: route.status }).toString()}`;
    }

    case "agents": {
      if (route.machine === null) {
        return AGENTS;
      }

      return `${AGENTS}?${new URLSearchParams({ machine: route.machine }).toString()}`;
    }

    case "machine": {
      const tab = route.tab === "overview" ? "" : `/${route.tab}`;

      const unit =
        route.tab === "logs" && route.unit !== undefined && route.unit !== ""
          ? `?${new URLSearchParams({ unit: route.unit }).toString()}`
          : "";

      return `${MACHINE}${encodeURIComponent(route.name)}${tab}${unit}`;
    }

    case "machines": {
      return route.state === null ? MACHINES : `${STATE}${route.state}`;
    }

    case "overview": {
      return "";
    }

    case "api":
    case "settings": {
      return route.kind;
    }

    default: {
      return route satisfies never;
    }
  }
};

export const hrefOf = (route: Route) => `#/${pathOf(route)}`;

/** What a page is about: one machine, all of them, or the hub itself. */
export type Scope =
  | { of: "fleet" }
  | { of: "hub" }
  | { of: "machine"; name: string };

export const scopeOf = (route: Route) => {
  if (route.kind === "machine") {
    return { name: route.name, of: "machine" } satisfies Scope;
  }

  if (route.kind === "agents" && route.machine !== null) {
    return { name: route.machine, of: "machine" } satisfies Scope;
  }

  return (
    route.kind === "api" || route.kind === "settings"
      ? { of: "hub" }
      : { of: "fleet" }
  ) satisfies Scope;
};

const toMachine = (route: Route, name: string) => {
  switch (route.kind) {
    case "activity": {
      return { kind: "machine", tab: "activity", name } satisfies Route;
    }

    case "agents": {
      return { kind: "agents", machine: name } satisfies Route;
    }

    case "machine": {
      return { kind: "machine", tab: route.tab, name } satisfies Route;
    }

    case "machines":
    case "overview": {
      return { kind: "machine", tab: "overview", name } satisfies Route;
    }

    case "api":
    case "settings": {
      return route;
    }

    default: {
      return route satisfies never;
    }
  }
};

const toFleet = (route: Route) => {
  if (route.kind === "agents") {
    return { kind: "agents", machine: null } satisfies Route;
  }

  if (route.kind !== "machine") {
    return route;
  }

  switch (route.tab) {
    case "activity": {
      return { kind: "activity", status: "all" } satisfies Route;
    }

    case "logs":
    case "network":
    case "processes":
    case "services":
    case "updates":
    case "workspace": {
      return { kind: "machines", state: null } satisfies Route;
    }

    case "overview": {
      return OVERVIEW;
    }

    default: {
      return route.tab satisfies never;
    }
  }
};

/** The same page for another machine, or for all of them when `machine` is null. */
export const scopedTo = (route: Route, machine: string | null) =>
  machine === null ? toFleet(route) : toMachine(route, machine);

const TAB_KEYS = {
  ArrowLeft: (index: number, count: number) => (index - 1 + count) % count,
  ArrowRight: (index: number, count: number) => (index + 1) % count,
  End: (_: number, count: number) => count - 1,
  Home: () => 0,
} satisfies Record<string, (index: number, count: number) => number>;

const isTabKey = (key: string): key is keyof typeof TAB_KEYS =>
  Object.hasOwn(TAB_KEYS, key);

/**
 * The tab a key moves to from `tab`, or null for a key that does not move. Left and Right wrap
 * around, and Home and End go to the first and the last tab.
 */
export const tabAfter = (key: string, tab: MachineTab) => {
  if (!isTabKey(key)) {
    return null;
  }

  const count = MACHINE_TABS.length;

  return MACHINE_TABS[TAB_KEYS[key](MACHINE_TABS.indexOf(tab), count)] ?? null;
};

type Change = "hashchange" | "popstate";

interface Place {
  addEventListener: (type: Change, listener: () => void) => void;
  location: { hash: string; replace: (url: string) => void };
  removeEventListener: (type: Change, listener: () => void) => void;
}

const CHANGES = ["popstate", "hashchange"] as const;

/**
 * The page's address as a store React can follow. `navigate` adds a history entry, or with
 * `replace` takes the place of the current one; either way subscribers hear the change. `tidy`
 * replaces an address that names the machine the page shows some other way, such as a tab the
 * page does not know, with that machine's own.
 */
export const createRouter = (place: () => Place) => {
  let hash: string | null = null;
  let route: Route = OVERVIEW;

  const getRoute = () => {
    const next = place().location.hash;

    if (next !== hash) {
      hash = next;
      route = parseRoute(next);
    }

    return route;
  };

  const navigate = (to: Route, { replace = false } = {}) => {
    const { location } = place();

    if (replace) {
      location.replace(hrefOf(to));
    } else {
      location.hash = hrefOf(to);
    }
  };

  return {
    getRoute,
    navigate,
    getServerRoute: () => OVERVIEW,
    subscribe: (listener: () => void) => {
      for (const change of CHANGES) {
        place().addEventListener(change, listener);
      }

      return () => {
        for (const change of CHANGES) {
          place().removeEventListener(change, listener);
        }
      };
    },
    tidy: (shown: Route) => {
      if (shown.kind === "machine" && place().location.hash !== hrefOf(shown)) {
        navigate(shown, { replace: true });
      }
    },
  };
};

export const router = createRouter(() => window);
