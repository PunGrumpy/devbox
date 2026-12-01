export type Route = { kind: "fleet" } | { kind: "machine"; name: string };

const FLEET: Route = { kind: "fleet" };
const MACHINE = "#/machines/";

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
};

export const parseRoute = (hash: string) => {
  const name = hash.startsWith(MACHINE)
    ? decoded(hash.slice(MACHINE.length))
    : "";

  return name === "" ? FLEET : ({ kind: "machine", name } satisfies Route);
};

export const hrefOf = (route: Route) =>
  route.kind === "fleet" ? "#/" : `${MACHINE}${encodeURIComponent(route.name)}`;

type Change = "hashchange" | "popstate";

interface Place {
  addEventListener: (type: Change, listener: () => void) => void;
  location: { hash: string };
  removeEventListener: (type: Change, listener: () => void) => void;
}

const CHANGES = ["popstate", "hashchange"] as const;

export const createRouter = (place: () => Place) => {
  let hash: string | null = null;
  let route: Route = FLEET;

  return {
    getRoute: () => {
      const next = place().location.hash;

      if (next !== hash) {
        hash = next;
        route = parseRoute(next);
      }

      return route;
    },
    getServerRoute: () => FLEET,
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
