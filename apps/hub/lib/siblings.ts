import type { Item as Raised } from "@/lib/attention";
import { databasesIn, databaseStanding, isDatabase } from "@/lib/databases";
import type { DatabaseStanding, FleetDatabase } from "@/lib/databases";
import { isSettingUp } from "@/lib/drift";
import { isTailscaleOnly } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { isProject, standingOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";
import type { Known, Subject } from "@/lib/subject";

const LOOKS = ["away", "failed", "idle", "live", "look", "working"] as const;

/** How a project, a database or a machine stands: the mark it has, and the words that say the same. */
export interface State {
  readonly look: (typeof LOOKS)[number];
  readonly said: string;
}

/** What the hub knows of what a page can switch between. */
export interface Fleet extends Known {
  /** Each machine's most urgent item, by its name. */
  readonly marks?: ReadonlyMap<string, Raised>;
}

/** One machine, project or database the page can switch to. */
export interface Sibling {
  readonly isCurrent: boolean;
  readonly key: string;
  readonly label: string;
  /** The machine a project or a database is on, where its name alone is another one's too. */
  readonly on: string | null;
  readonly state: State;
  readonly subject: Subject;
  readonly to: Route;
}

const PROJECT_STATE = {
  deploying: { look: "working", said: "deploying" },
  down: { look: "failed", said: "not running" },
  failed: { look: "failed", said: "its last deploy failed" },
  live: { look: "live", said: "live" },
  locked: { look: "look", said: "its repo needs the deploy key" },
  none: { look: "idle", said: "not deployed" },
  silent: { look: "failed", said: "not answering" },
} satisfies Record<ReturnType<typeof standingOf>["kind"], State>;

const OFFLINE = { look: "away", said: "offline" } satisfies State;

const projectState = (project: Project) =>
  (project.online
    ? PROJECT_STATE[standingOf(project).kind]
    : OFFLINE) satisfies State;

const DATABASE_STATE = {
  down: { look: "failed", said: "not running" },
  failed: { look: "failed", said: "it never worked" },
  held: { look: "failed", said: "its last update failed" },
  settling: { look: "working", said: "on its way" },
  up: { look: "live", said: "running" },
} satisfies Record<DatabaseStanding, State>;

const machineState = (machine: Machine, mark: Raised | undefined) => {
  if (machine.state === "offline") {
    return OFFLINE;
  }

  if (isSettingUp(machine)) {
    return { look: "working", said: "setting up" } satisfies State;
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

const collator = new Intl.Collator("en", { numeric: true });

type Shows<Kind extends Route["kind"]> = Extract<Route, { kind: Kind }>;

const projectsBeside = (
  projects: readonly Project[],
  route: Shows<"project">
) => {
  const named = Map.groupBy(projects, ({ name }) => name);

  return projects
    .toSorted(
      (a, b) =>
        collator.compare(a.name, b.name) ||
        collator.compare(a.machine, b.machine)
    )
    .map((project) => {
      const { machine, name } = project;

      return {
        isCurrent: isProject(project, route),
        key: `${machine}/${name}`,
        label: name,
        on: named.get(name)?.length === 1 ? null : machine,
        state: projectState(project),
        subject: { project, kind: "project" },
        to: { machine, name, kind: "project", tab: route.tab },
      } satisfies Sibling;
    });
};

const databasesBeside = (
  databases: readonly FleetDatabase[],
  route: Shows<"database">
) => {
  const named = Map.groupBy(databases, ({ name }) => name);

  return databases.map((database) => {
    const { machine, name, online } = database;

    return {
      isCurrent: isDatabase(database, route),
      key: `${machine}/${name}`,
      label: name,
      on: named.get(name)?.length === 1 ? null : machine,
      state: online ? DATABASE_STATE[databaseStanding(database)] : OFFLINE,
      subject: { database, kind: "database" },
      to: { machine, name, kind: "database", tab: route.tab },
    } satisfies Sibling;
  });
};

const machinesBeside = (
  { machines, marks }: Fleet,
  route: Shows<"machine">
) => {
  const isShown = ({ name }: Machine) =>
    name.toLowerCase() === route.name.toLowerCase();

  return machines
    .filter((machine) => isShown(machine) || !isTailscaleOnly(machine))
    .toSorted((a, b) => collator.compare(a.name, b.name))
    .map(
      (machine) =>
        ({
          isCurrent: isShown(machine),
          key: machine.name,
          label: machine.name,
          on: null,
          state: machineState(machine, marks?.get(machine.name)),
          subject: { machine, kind: "machine" },
          to: { kind: "machine", name: machine.name, tab: route.tab },
        }) satisfies Sibling
    );
};

/**
 * Every machine, project or database the page at `route` can switch to, by name, each at the tab that shows
 * now, so a person can read the logs of one after another. None on a page that is not about one of
 * them, and none where there is no other to go to.
 */
export const siblingsOf = (route: Route, fleet: Fleet) => {
  const beside = () => {
    if (route.kind === "machine") {
      return machinesBeside(fleet, route);
    }

    if (route.kind === "database") {
      return databasesBeside(databasesIn(fleet.machines), route);
    }

    return route.kind === "project"
      ? projectsBeside(fleet.projects ?? [], route)
      : [];
  };

  const all = beside();

  return all.some(({ isCurrent }) => !isCurrent) ? all : [];
};

/** The one before the one that shows and the one after it, round from the last to the first, or null where it has none beside it. */
export const besideOf = (siblings: readonly Sibling[]) => {
  const at = siblings.findIndex(({ isCurrent }) => isCurrent);
  const before = siblings.at(at - 1);
  const after = siblings.at((at + 1) % siblings.length);

  return at === -1 || before === undefined || after === undefined
    ? null
    : { after, before, nth: at + 1 };
};
