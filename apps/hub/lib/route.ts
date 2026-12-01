import { STATES } from "@/lib/machines";
import type { MachineState } from "@/lib/machines";

export type Route =
  | { kind: "agents" }
  | { kind: "machine"; name: string }
  | { kind: "machines"; state: MachineState | null }
  | { kind: "overview" }
  | { kind: "settings" };

const OVERVIEW: Route = { kind: "overview" };
const MACHINES = "machines";
const MACHINE = `${MACHINES}/`;
const STATE = `${MACHINES}?state=`;

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
};

const stateOf = (text: string) =>
  STATES.find((state) => state === text) ?? null;

const parsePath = (path: string) => {
  if (path === "agents" || path === "settings") {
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

  const name = path.startsWith(MACHINE)
    ? decoded(path.slice(MACHINE.length))
    : "";

  return name === "" ? OVERVIEW : ({ kind: "machine", name } satisfies Route);
};

export const parseRoute = (hash: string) =>
  parsePath(hash.replace(/^#\/?/u, ""));

const pathOf = (route: Route) => {
  switch (route.kind) {
    case "machine": {
      return `${MACHINE}${encodeURIComponent(route.name)}`;
    }

    case "machines": {
      return route.state === null ? MACHINES : `${STATE}${route.state}`;
    }

    case "overview": {
      return "";
    }

    case "agents":
    case "settings": {
      return route.kind;
    }

    default: {
      return route satisfies never;
    }
  }
};

export const hrefOf = (route: Route) => `#/${pathOf(route)}`;

type Change = "hashchange" | "popstate";

interface Place {
  addEventListener: (type: Change, listener: () => void) => void;
  location: { hash: string };
  removeEventListener: (type: Change, listener: () => void) => void;
}

const CHANGES = ["popstate", "hashchange"] as const;

export const createRouter = (place: () => Place) => {
  let hash: string | null = null;
  let route: Route = OVERVIEW;

  return {
    getRoute: () => {
      const next = place().location.hash;

      if (next !== hash) {
        hash = next;
        route = parseRoute(next);
      }

      return route;
    },
    getServerRoute: () => OVERVIEW,
    navigate: (to: Route) => {
      place().location.hash = hrefOf(to);
    },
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
  };
};

export const router = createRouter(() => window);
