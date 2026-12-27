import type { OutlineName } from "@/components/icons";
import { waitingCount } from "@/lib/agents";
import type { Item as Raised } from "@/lib/attention";
import { isSettingUp } from "@/lib/drift";
import { connectedTo, INTEGRATIONS } from "@/lib/integrations";
import type { IntegrationId } from "@/lib/integrations";
import { isTailscaleOnly } from "@/lib/machines";
import type { Cloudflare, Machine } from "@/lib/machines";
import { isProject, standingOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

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

  if (target.kind === "projects") {
    return route.kind === "projects";
  }

  if (target.kind === "machine") {
    return route.kind === "machine" && route.name === target.name;
  }

  if (target.kind === "project") {
    return route.kind === "project" && isProject(route, target);
  }

  return hrefOf(route) === hrefOf(target);
};

const LOOKS = ["away", "failed", "idle", "live", "look", "working"] as const;

/**
 * How a project or a machine stands, as its row in the sidebar draws it. Trouble and work have a
 * word of their own at the row's end, and what goes well is only heard.
 */
export interface State {
  readonly look: (typeof LOOKS)[number];
  /** How it stands, for a screen reader and the row's tip. */
  readonly said: string;
  readonly word?: string;
}

export interface Item {
  icon: OutlineName;
  integration?: IntegrationId;
  label: string;
  state?: State;
  to: Route;
  waiting?: number;
}

/** What the sidebar's groups list. */
export interface Fleet {
  machines: readonly Machine[];
  /** Each machine's most urgent item, by its name. */
  marks?: ReadonlyMap<string, Raised>;
  /** What the hub deploys, or null while it has not said. */
  projects?: readonly Project[] | null;
}

export const firstOf = (machines: readonly Machine[], urgent = 0) =>
  [
    { icon: "home", label: "Home", to: { kind: "overview" } },
    {
      icon: "look",
      label: "Needs a look",
      to: { kind: "look" },
      waiting: urgent,
    },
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
  ] satisfies readonly Item[];

export const PROJECT_PAGES = [
  { icon: "projects", label: "All projects", to: { kind: "projects" } },
] satisfies readonly Item[];

export const MACHINE_PAGES = [
  {
    icon: "machines",
    label: "All machines",
    to: { kind: "machines", state: null },
  },
  { icon: "network", label: "Topology", to: { kind: "topology" } },
] satisfies readonly Item[];

const PROJECT_STATE = {
  deploying: { look: "working", said: "deploying", word: "Deploying" },
  down: { look: "failed", said: "not running", word: "Not running" },
  failed: { look: "failed", said: "its last deploy failed", word: "Failed" },
  live: { look: "live", said: "live" },
  locked: {
    look: "look",
    said: "its repo needs the deploy key",
    word: "Needs its key",
  },
  none: { look: "idle", said: "not deployed", word: "Not deployed" },
  silent: { look: "failed", said: "not answering", word: "Not answering" },
} satisfies Record<ReturnType<typeof standingOf>["kind"], State>;

const OFFLINE = {
  look: "away",
  said: "offline",
  word: "Offline",
} satisfies State;

const projectState = (project: Project) =>
  (project.online
    ? PROJECT_STATE[standingOf(project).kind]
    : OFFLINE) satisfies State;

const machineState = (machine: Machine, mark: Raised | undefined) => {
  if (machine.state === "offline") {
    return OFFLINE;
  }

  if (isSettingUp(machine)) {
    return {
      look: "working",
      said: "setting up",
      word: "Setting up",
    } satisfies State;
  }

  if (mark?.severity === "urgent") {
    return { look: "failed", said: "needs you now" } satisfies State;
  }

  return (
    mark?.severity === "warning"
      ? { look: "look", said: "needs a look" }
      : { look: "live", said: "online" }
  ) satisfies State;
};

const RANK = {
  away: 3,
  failed: 0,
  idle: 2,
  live: 2,
  look: 1,
  working: 1,
} satisfies Record<State["look"], number>;

const FEW = 5;

interface Ranked {
  readonly item: Item;
  readonly rank: number;
}

const fewOf = (ranked: readonly Ranked[], route: Route) => {
  if (ranked.length <= FEW + 1) {
    return { items: ranked.map(({ item }) => item), rest: 0 };
  }

  const nearest = ({ item, rank }: Ranked) =>
    currentOf(route, item.to) === undefined ? rank : -1;

  const taken = new Set(
    ranked.toSorted((a, b) => nearest(a) - nearest(b)).slice(0, FEW)
  );

  return {
    items: ranked.flatMap((each) => (taken.has(each) ? [each.item] : [])),
    rest: ranked.length - FEW,
  };
};

const collator = new Intl.Collator("en", { numeric: true });

/**
 * The few projects the sidebar has room for, each with how it stands, and how many it leaves out.
 * The one the page shows is always among them, then those with trouble or at work, so the list never
 * hides what needs a look. They stand by name whatever got them in, so a row keeps its place when
 * its state changes, and one row too many shows in place of the line that would say so. Two projects
 * of one name are told apart by their machine.
 */
export const projectsIn = (projects: readonly Project[], route: Route) => {
  const named = Map.groupBy(projects, ({ name }) => name);

  return fewOf(
    projects
      .toSorted(
        (a, b) =>
          collator.compare(a.name, b.name) ||
          collator.compare(a.machine, b.machine)
      )
      .map((project) => {
        const { machine, name } = project;
        const state = projectState(project);

        return {
          item: {
            icon: "projects",
            label:
              named.get(name)?.length === 1 ? name : `${name} on ${machine}`,
            to: { machine, name, kind: "project", tab: "overview" },
            state,
          },
          rank: RANK[state.look],
        } satisfies Ranked;
      }),
    route
  );
};

/** The few machines the sidebar has room for, chosen as its projects are. A device that is only on the tailnet is left to the full list. */
export const machinesIn = (
  { machines, marks }: Pick<Fleet, "machines" | "marks">,
  route: Route
) =>
  fewOf(
    machines
      .filter((machine) => !isTailscaleOnly(machine))
      .toSorted((a, b) => collator.compare(a.name, b.name))
      .map((machine) => {
        const state = machineState(machine, marks?.get(machine.name));

        return {
          item: {
            icon: "machines",
            label: machine.name,
            to: { kind: "machine", name: machine.name, tab: "overview" },
            state,
          },
          rank: RANK[state.look],
        } satisfies Ranked;
      }),
    route
  );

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

  if (to.kind === "project") {
    return (
      route.kind === "project-form" &&
      route.of !== null &&
      isProject(route.of, to)
    );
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
