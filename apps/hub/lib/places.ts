import type { OutlineName } from "@/components/icons";
import { newestRun } from "@/lib/activity";
import type { Item } from "@/lib/attention";
import {
  databaseNamed,
  databasesIn,
  databaseStanding,
  isBackupFailed,
  isDatabase,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { missingCount } from "@/lib/drift";
import { countWords, glanceOf } from "@/lib/host";
import { isStale } from "@/lib/look";
import { machineNamed } from "@/lib/machines";
import type { Host, Machine, Snapshot } from "@/lib/machines";
import { isProject, standingOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import {
  DATABASE_TAB_LABEL,
  DATABASE_TABS,
  MACHINE_TABS,
  PROJECT_TAB_LABEL,
  PROJECT_TABS,
  TAB_LABEL,
} from "@/lib/route";
import type { DatabaseTab, MachineTab, ProjectTab, Route } from "@/lib/route";
import type { applyMark } from "@/lib/setup";

/** The address of one machine, one project or one database, whose page has places of its own. */
export type ThingRoute = Extract<
  Route,
  { kind: "database" | "machine" | "project" }
>;

/** What a place holds that the one in view does not say: a failure, something on its way, or something to do. */
export interface PlaceMark {
  readonly look: "failed" | "going" | "waiting";
  readonly said: string;
}

/** One part of a thing's page, such as a machine's Logs, and the address it stands at. */
export interface Place {
  readonly icon: OutlineName;
  readonly key: string;
  readonly label: string;
  readonly mark: PlaceMark | null;
  readonly to: Route;
}

/** The places of the thing at an address, under its name, with the list that holds it. */
export interface Places {
  readonly current: string;
  readonly from: { readonly label: string; readonly to: Route };
  readonly name: string;
  readonly places: readonly Place[];
}

export const isThing = (route: Route | null): route is ThingRoute =>
  route?.kind === "machine" ||
  route?.kind === "project" ||
  route?.kind === "database";

/** What a person last picked on a machine's page, which its places go back to. */
export interface Picked {
  readonly machine: string | null;
  /** The service that Logs last read. */
  readonly unit?: string;
  /** The user that Users last showed. */
  readonly user?: string;
}

export const NOTHING_PICKED: Picked = { machine: null };

/** What is picked once the page at `route` shows: what it names itself, or what was picked on that machine before. */
export const pickedAt = (picked: Picked, route: Route) => {
  if (route.kind !== "machine") {
    return picked;
  }

  const { name, tab, unit, user } = route;

  const before =
    picked.machine === name ? picked : ({ machine: name } satisfies Picked);

  if (tab === "logs" && unit !== before.unit) {
    return { ...before, unit } satisfies Picked;
  }

  return tab === "users" && user !== before.user
    ? ({ ...before, user } satisfies Picked)
    : before;
};

const MACHINE_ICON = {
  activity: "activity",
  logs: "file",
  network: "network",
  overview: "gauge",
  processes: "processes",
  services: "services",
  updates: "updates",
  users: "people",
} satisfies Record<MachineTab, OutlineName>;

const PROJECT_ICON = {
  data: "database",
  logs: "file",
  overview: "gauge",
  releases: "releases",
  settings: "settings",
} satisfies Record<ProjectTab, OutlineName>;

const DATABASE_ICON = {
  backups: "backups",
  overview: "gauge",
  settings: "settings",
} satisfies Record<DatabaseTab, OutlineName>;

/** What the hub knows that the places of a thing say something about. */
export interface Known {
  /** How the last Apply on the machine goes, which its page alone knows. */
  readonly applying?: ReturnType<typeof applyMark>;
  /** What needs the person across the hub. */
  readonly items?: readonly Item[];
  readonly machines: readonly Machine[];
  readonly projects?: readonly Project[] | null;
  readonly troubles?: Snapshot["projectTroubles"];
}

const failed = (said: string) => ({ said, look: "failed" }) satisfies PlaceMark;
const going = (said: string) => ({ said, look: "going" }) satisfies PlaceMark;

const waiting = (said: string) =>
  ({ said, look: "waiting" }) satisfies PlaceMark;

type Said = ReadonlySet<Item["kind"]>;

const servicesMark = (host: Host, said: Said) => {
  const count = glanceOf(host).failed.length;

  if (count === 0 || said.has("failed")) {
    return null;
  }

  return failed(count === 1 ? "a service failed" : `${count} services failed`);
};

const updatesMark = (host: Host, said: Said) => {
  const security = host.updates?.security ?? 0;

  const waits = [
    ...(glanceOf(host).reboot && !said.has("reboot")
      ? ["a reboot is required"]
      : []),
    ...(security === 0 ? [] : [countWords(security, "security update")]),
  ];

  return waits.length === 0 ? null : waiting(waits.join(", "));
};

const usersMark = (
  machine: Machine,
  said: Said,
  applying: Known["applying"]
) => {
  const count = said.has("missing") ? 0 : missingCount(machine);

  if (applying === "applying") {
    return going("a change is being applied");
  }

  if (applying === "failed") {
    return failed(
      count === 0
        ? "the last change failed"
        : `the last change failed, ${count} missing`
    );
  }

  return count === 0 ? null : waiting(`${count} missing`);
};

const activityMark = (machine: Machine, said: Said) => {
  const status = newestRun(machine)?.status;

  if (status === "failed") {
    return said.has("run") ? null : failed("the last run failed");
  }

  return status === "running" ? going("a run is going") : null;
};

const machineMark = (
  machine: Machine,
  tab: MachineTab,
  said: Said,
  applying: Known["applying"]
) => {
  const { host } = machine;

  if (tab === "activity") {
    return activityMark(machine, said);
  }

  if (tab === "users") {
    return usersMark(machine, said, applying);
  }

  if (tab === "services" && host !== undefined) {
    return servicesMark(host, said);
  }

  return tab === "updates" && host !== undefined
    ? updatesMark(host, said)
    : null;
};

const releasesMark = (project: Project) => {
  if (project.deployment.next !== null) {
    return going("a deploy is on its way");
  }

  return standingOf(project).kind !== "locked" &&
    project.releases.at(0)?.outcome === "failed"
    ? failed("the last deploy failed")
    : null;
};

const projectMark = (
  project: Project,
  tab: ProjectTab,
  shown: ProjectTab,
  troubles: Known["troubles"]
) => {
  if (!project.online) {
    return null;
  }

  if (tab === "data") {
    return isStale(project, troubles) || project.backup?.last.last === "failed"
      ? waiting("its backups need a look")
      : null;
  }

  if (shown === "overview") {
    return null;
  }

  if (tab === "releases") {
    return releasesMark(project);
  }

  const { kind } = standingOf(project);

  return tab === "overview" && (kind === "down" || kind === "silent")
    ? failed("it does not answer")
    : null;
};

const databaseMark = (
  database: FleetDatabase,
  tab: DatabaseTab,
  shown: DatabaseTab
) => {
  if (!database.online || tab === "settings") {
    return null;
  }

  if (tab === "backups") {
    return isBackupFailed(database) ? waiting("its last backup failed") : null;
  }

  const standing = databaseStanding(database);

  if (shown === "overview" || standing === "up") {
    return null;
  }

  return standing === "settling"
    ? going("something is on its way")
    : failed("it needs a look");
};

const machineTo = (name: string, tab: MachineTab, { unit, user }: Picked) => {
  const to = { name, tab, kind: "machine" } satisfies Route;

  if (tab === "logs" && unit !== undefined) {
    return { ...to, unit } satisfies Route;
  }

  return tab === "users" && user !== undefined
    ? ({ ...to, user } satisfies Route)
    : to;
};

const ofMachine = (
  { name, tab: shown }: Extract<Route, { kind: "machine" }>,
  picked: Picked,
  { applying, items = [], machines }: Known
) => {
  const machine = machineNamed(machines, name);

  const said = new Set(
    items.flatMap(({ kind, machine: on }) =>
      shown === "overview" && on === machine?.name ? [kind] : []
    )
  );

  return {
    current: shown,
    from: { label: "Machines", to: { kind: "machines", state: null } },
    name: machine?.name ?? name,
    places: MACHINE_TABS.map((tab) => ({
      icon: MACHINE_ICON[tab],
      key: tab,
      label: TAB_LABEL[tab],
      mark: machine === null ? null : machineMark(machine, tab, said, applying),
      to: machineTo(
        name,
        tab,
        picked.machine === name ? picked : NOTHING_PICKED
      ),
    })),
  } satisfies Places;
};

const ofProject = (
  route: Extract<Route, { kind: "project" }>,
  { projects, troubles }: Known
) => {
  const { machine, name, tab: shown } = route;
  const project = projects?.find((each) => isProject(each, route));

  return {
    name,
    current: shown,
    from: { label: "Projects", to: { kind: "projects" } },
    places: PROJECT_TABS.map((tab) => ({
      icon: PROJECT_ICON[tab],
      key: tab,
      label: PROJECT_TAB_LABEL[tab],
      mark:
        project === undefined
          ? null
          : projectMark(project, tab, shown, troubles),
      to: { machine, name, tab, kind: "project" },
    })),
  } satisfies Places;
};

const ofDatabase = (
  route: Extract<Route, { kind: "database" }>,
  { machines }: Known
) => {
  const { machine, name, tab: shown } = route;

  const database = databasesIn(machines).find((each) =>
    isDatabase(each, route)
  );

  return {
    name,
    current: shown,
    from: { label: "Databases", to: { kind: "databases" } },
    places: DATABASE_TABS.map((tab) => ({
      icon: DATABASE_ICON[tab],
      key: tab,
      label: DATABASE_TAB_LABEL[tab],
      mark: database === undefined ? null : databaseMark(database, tab, shown),
      to: { machine, name, tab, kind: "database" },
    })),
  } satisfies Places;
};

/** What the place at `route` is called. */
export const placeLabelOf = (route: ThingRoute) => {
  if (route.kind === "machine") {
    return TAB_LABEL[route.tab];
  }

  return route.kind === "project"
    ? PROJECT_TAB_LABEL[route.tab]
    : DATABASE_TAB_LABEL[route.tab];
};

const NOTHING_KNOWN: Known = { machines: [] };

/**
 * The places of the machine, project or database at `route`, which the sidebar lists in the areas'
 * place and a phone in a bar under the page's own. A place has a mark when it holds trouble that the
 * one in view does not say. What they are is known without the hub, and how they stand is not.
 */
export const placesOf = (
  route: ThingRoute,
  known: Known = NOTHING_KNOWN,
  picked: Picked = NOTHING_PICKED
) => {
  if (route.kind === "machine") {
    return ofMachine(route, picked, known);
  }

  return route.kind === "project"
    ? ofProject(route, known)
    : ofDatabase(route, known);
};

/** Whether the hub knows by now that there is nothing at `route`, which then has no places either. */
export const isMissing = (
  route: ThingRoute,
  { machines, projects }: Pick<Known, "machines" | "projects">
) => {
  if (route.kind === "machine") {
    return machineNamed(machines, route.name) === null;
  }

  return route.kind === "project"
    ? projects?.some((each) => isProject(each, route)) === false
    : databaseNamed(machines, route) === null;
};
