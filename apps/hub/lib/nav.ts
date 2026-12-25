import type { OutlineName } from "@/components/icons";
import { waitingCount } from "@/lib/agents";
import { connectedTo, INTEGRATIONS } from "@/lib/integrations";
import type { IntegrationId } from "@/lib/integrations";
import type { Cloudflare, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";
import { NO_OFFERS } from "@/lib/search";
import type { Offers } from "@/lib/search";

const isCurrent = (route: Route, target: Route) => {
  if (target.kind === "activity") {
    return route.kind === "activity";
  }

  if (target.kind === "agents") {
    return route.kind === "agents";
  }

  if (target.kind === "machines") {
    return route.kind === "machines";
  }

  return hrefOf(route) === hrefOf(target);
};

export interface Item {
  count?: number;
  icon: OutlineName;
  integration?: IntegrationId;
  label: string;
  to: Route;
  waiting?: number;
}

const PROJECTS_ITEM = {
  icon: "projects",
  label: "Projects",
  to: { kind: "projects" },
} satisfies Item;

export const firstOf = (
  machines: readonly Machine[],
  offers: Offers = NO_OFFERS
) =>
  [
    { icon: "home", label: "Home", to: { kind: "overview" } },
    {
      icon: "agents",
      label: "Agents",
      to: { kind: "agents", machine: null },
      waiting: waitingCount({ machines }),
    },
    {
      icon: "activity",
      label: "Activity",
      to: { kind: "activity", status: "all" },
    },
    ...(offers.has("projects") ? [PROJECTS_ITEM] : []),
  ] satisfies readonly Item[];

export const machinesOf = (machines: readonly Machine[]) =>
  [
    {
      count: machines.length,
      icon: "machines",
      label: "All machines",
      to: { kind: "machines", state: null },
    },
    { icon: "network", label: "Topology", to: { kind: "topology" } },
  ] satisfies readonly Item[];

export const integrationsOf = (cloudflare: Cloudflare | null) => [
  {
    icon: "plugs",
    label: "All integrations",
    to: { kind: "integrations" },
  } satisfies Item,
  ...connectedTo(cloudflare).map(
    (integration) =>
      ({
        integration,
        icon: "plugs",
        label: INTEGRATIONS[integration].name,
        to: { integration, kind: "integrations" },
      }) satisfies Item
  ),
];

const UNDER_MACHINES: ReadonlySet<Route["kind"]> = new Set([
  "machine",
  "provision",
]);

const holds = (to: Route, route: Route) => {
  if (to.kind === "integrations") {
    return to.integration === undefined && route.kind === "integrations";
  }

  return to.kind === "projects"
    ? route.kind === "project" || route.kind === "project-form"
    : to.kind === "machines" && UNDER_MACHINES.has(route.kind);
};

export const currentOf = (route: Route, to: Route) => {
  if (isCurrent(route, to)) {
    return "page";
  }

  return holds(to, route) ? "true" : undefined;
};
