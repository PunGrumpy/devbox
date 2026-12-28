import { databaseStanding } from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { hostnameIn, STATE_LABEL } from "@/lib/machines";
import type { Database, Host, Machine, Snapshot } from "@/lib/machines";
import {
  addressOf,
  certificateText,
  isSettled,
  standingOf,
} from "@/lib/projects";
import type { Domain, Project, Standing } from "@/lib/projects";
import { listenersOn, unitsIn } from "@/lib/reach";
import type { Listener } from "@/lib/reach";
import { remember } from "@/lib/same";
import {
  DATABASE_STANDING,
  databaseStandingText,
  PROJECT_STANDING,
  standingText,
} from "@/lib/standing";

/** The kinds of things on the map, in the order a list of them has. */
export const THING_KINDS = [
  "machine",
  "domain",
  "project",
  "database",
  "service",
] as const;

export type ThingKind = (typeof THING_KINDS)[number];

/** What names one thing on the map, as an address holds it. */
export interface ThingName {
  readonly kind: ThingKind;
  readonly machine: string;
  /** Its own name, which for a machine is the machine's. */
  readonly name: string;
}

/** How a thing stands, in words, and whether it wants the person. */
export interface Stand {
  /** Whether it runs and answers now, as far as the hub knows. */
  readonly isUp: boolean;
  readonly text: string;
  readonly trouble: "failed" | "look" | null;
}

interface Named extends Stand {
  readonly id: string;
  readonly machine: string;
  readonly name: string;
}

export type MachineThing = Named & {
  readonly kind: "machine";
  readonly of: Machine;
};

export type DomainThing = Named & {
  readonly href: string;
  readonly kind: "domain";
};

export type ProjectThing = Named & {
  readonly kind: "project";
  readonly of: Project;
  readonly standing: Standing;
};

export type DatabaseThing = Named & {
  readonly kind: "database";
  readonly of: FleetDatabase;
};

export type ServiceThing = Named & {
  readonly kind: "service";
  readonly of: Listener;
};

/** One thing on the map. */
export type Thing =
  | DatabaseThing
  | DomainThing
  | MachineThing
  | ProjectThing
  | ServiceThing;

/** One thing needs another: the first ends where the second does. */
export interface Line {
  readonly from: string;
  /**
   * Whether the one has the other now. It does not while they are still being connected or taken
   * apart, or once that was cut off.
   */
  readonly holds: boolean;
  readonly kind: "runs on" | "serves" | "uses";
  readonly to: string;
}

/** A machine with everything the hub knows to be on it. */
export interface Site {
  readonly lines: readonly Line[];
  readonly machine: MachineThing;
  /** All but the machine, by kind and then by name. */
  readonly things: readonly Exclude<Thing, MachineThing>[];
}

/** Every thing the hub knows of, and what needs what. */
export interface Graph {
  readonly lines: readonly Line[];
  /** By the machine's name. */
  readonly sites: readonly Site[];
  readonly things: ReadonlyMap<string, Thing>;
}

const collator = new Intl.Collator("en", { numeric: true });

const byName = (a: string, b: string) =>
  collator.compare(a, b) || a.localeCompare(b, "en");

/** What a thing is known by all over the map. */
export const idOf = ({ kind, machine, name }: ThingName) =>
  [kind, machine, name].map(encodeURIComponent).join("/");

/** What names `thing` in an address. A service goes by its unit there, which no process shares. */
export const nameOf = (thing: Thing) => {
  const { kind, machine, name } = thing;

  return {
    kind,
    machine,
    name: kind === "service" ? (thing.of.unit ?? name) : name,
  } satisfies ThingName;
};

const inOrder = (a: Thing, b: Thing) =>
  THING_KINDS.indexOf(a.kind) - THING_KINDS.indexOf(b.kind) ||
  byName(a.name, b.name) ||
  byName(a.machine, b.machine);

const AWAY = { isUp: false, text: "Offline", trouble: null } satisfies Stand;

const machineStand = ({ state }: Machine) =>
  ({
    isUp: state === "online",
    text: STATE_LABEL[state],
    trouble: null,
  }) satisfies Stand;

type Trouble = Stand["trouble"];

const TROUBLE = new Map<string, Trouble>([
  ["failed", "failed"],
  ["look", "look"],
]);

const isAnswering = ({ deployment: { live } }: Project, { kind }: Standing) =>
  live !== null && kind !== "down" && kind !== "silent";

const projectStand = (project: Project, standing: Standing) =>
  project.online
    ? ({
        isUp: isAnswering(project, standing),
        text: standingText(project, standing),
        trouble: TROUBLE.get(PROJECT_STANDING[standing.kind].mark) ?? null,
      } satisfies Stand)
    : AWAY;

const databaseStand = (database: FleetDatabase) => {
  if (!database.online) {
    return AWAY;
  }

  const standing = databaseStanding(database);

  return {
    isUp: database.running && database.image !== null,
    text: databaseStandingText(database),
    trouble: TROUBLE.get(DATABASE_STANDING[standing].mark) ?? null,
  } satisfies Stand;
};

const domainStand = (domain: Domain, project: ProjectThing) => {
  if (!project.of.online) {
    return AWAY;
  }

  return {
    isUp: project.isUp,
    text: certificateText(domain),
    trouble: isSettled(domain) ? null : "look",
  } satisfies Stand;
};

const domainThings = (project: ProjectThing) =>
  project.of.domains.map((domain) => {
    const { machine } = project;

    return {
      machine,
      ...domainStand(domain, project),
      href: addressOf(domain),
      id: idOf({ machine, kind: "domain", name: domain.name }),
      kind: "domain",
      name: domain.name,
    } satisfies DomainThing;
  });

const projectThing = (project: Project) => {
  const standing = standingOf(project);
  const { machine, name } = project;

  return {
    ...projectStand(project, standing),
    id: idOf({ kind: "project", machine, name }),
    kind: "project",
    machine,
    name,
    of: project,
    standing,
  } satisfies ProjectThing;
};

type Keeper = Pick<Machine, "name" | "state">;

const databaseThing = (database: Database, { name, state }: Keeper) => {
  const of = { ...database, machine: name, online: state === "online" };

  return {
    ...databaseStand(of),
    id: idOf({ kind: "database", machine: name, name: database.name }),
    kind: "database",
    machine: name,
    name: database.name,
    of,
  } satisfies DatabaseThing;
};

const serviceThing = (listener: Listener, { name, state }: Keeper) =>
  ({
    isUp: state === "online",
    text: state === "online" ? "Listening" : AWAY.text,
    trouble: null,
    id: idOf({
      kind: "service",
      machine: name,
      name: listener.unit ?? listener.name,
    }),
    kind: "service",
    machine: name,
    name: listener.name,
    of: listener,
  }) satisfies ServiceThing;

const tunnelThing = (hostname: string, { name, state }: Keeper) =>
  ({
    isUp: state === "online",
    text: state === "online" ? "At Cloudflare" : AWAY.text,
    trouble: null,
    href: `https://${hostname}`,
    id: idOf({ kind: "domain", machine: name, name: hostname }),
    kind: "domain",
    name: hostname,
    machine: name,
  }) satisfies DomainThing;

const usesOf = (
  { of: { projects = [] }, id }: DatabaseThing,
  things: ReadonlyMap<string, Thing>,
  machine: string
) => {
  const held = new Map<string, boolean>();

  for (const { connected, project } of projects) {
    const from = idOf({ machine, kind: "project", name: project });

    if (things.has(from)) {
      held.set(from, connected || held.get(from) === true);
    }
  }

  return [...held].map(
    ([from, holds]) => ({ from, holds, to: id, kind: "uses" }) satisfies Line
  );
};

const heldBy = remember(
  (
    _key: Host["ports"] | Machine,
    open: Host["ports"] | undefined,
    units: string,
    reported: Host["databases"],
    name: string,
    state: Machine["state"],
    tailnet: string | null,
    hostnames: string,
    _count: number,
    ...projects: readonly Project[]
  ) => {
    const machine = { name, state } satisfies Keeper;
    const self = idOf({ kind: "machine", machine: name, name });

    const served = projects.map((project) => {
      const thing = projectThing(project);

      return { domains: domainThings(thing), project: thing };
    });

    const databases = (reported ?? []).map((database) =>
      databaseThing(database, machine)
    );

    const tunnels = hostnames
      .split(" ")
      .filter(Boolean)
      .map((hostname) => tunnelThing(hostname, machine));

    const services =
      open === undefined
        ? []
        : listenersOn(open, units, tailnet).map((listener) =>
            serviceThing(listener, machine)
          );

    const things = new Map<string, Exclude<Thing, MachineThing>>(
      [
        ...served.flatMap(({ domains, project }) => [project, ...domains]),
        ...tunnels,
        ...databases,
        ...services,
      ].map((thing) => [thing.id, thing])
    );

    const lines = [
      ...served.flatMap(({ domains, project }) =>
        [...new Set(domains.map(({ id }) => id))].map(
          (from) =>
            ({
              from,
              holds: true,
              kind: "serves",
              to: project.id,
            }) satisfies Line
        )
      ),
      ...databases.flatMap((database) => usesOf(database, things, name)),
      ...[
        ...served.map(({ project }) => project),
        ...databases,
        ...services,
      ].map(
        ({ id }) =>
          ({
            from: id,
            holds: true,
            kind: "runs on",
            to: self,
          }) satisfies Line
      ),
      ...tunnels.map(
        ({ id }) =>
          ({
            from: id,
            holds: true,
            kind: "serves",
            to: self,
          }) satisfies Line
      ),
    ];

    return { lines, things: [...things.values()].toSorted(inOrder) };
  }
);

const siteOf = remember((machine: Machine, held: ReturnType<typeof heldBy>) => {
  const { name } = machine;

  return {
    ...held,
    machine: {
      ...machineStand(machine),
      id: idOf({ kind: "machine", machine: name, name }),
      kind: "machine",
      machine: name,
      name,
      of: machine,
    },
  } satisfies Site;
});

/** What the hub knows of the things the map is made from. */
export interface Fleet {
  readonly machines: readonly Machine[];
  readonly projects: readonly Project[];
  readonly tunnels?: Snapshot["tunnels"];
}

const hostnamesByMachine = ({ machines, tunnels = [] }: Fleet) => {
  const made = [
    ...tunnels,
    ...machines.flatMap(({ name, tunnel }) =>
      tunnel === null ? [] : [{ name, url: tunnel.url }]
    ),
  ];

  const byMachine = Map.groupBy(made, ({ name }) => name.toLowerCase());

  return ({ name }: Machine) =>
    [...new Set((byMachine.get(name.toLowerCase()) ?? []).map(hostnameIn))]
      .toSorted(byName)
      .join(" ");
};

/**
 * The one graph the map is drawn from. What each machine holds is worked out once and kept until
 * its ports, its databases or a project on it say something new, so a poll that only moved a latency
 * or the use of a service gives the very things it gave before.
 */
export const graphOf = (fleet: Fleet) => {
  const hostnamesOf = hostnamesByMachine(fleet);
  const projectsOn = Map.groupBy(fleet.projects, ({ machine }) => machine);

  const sites = fleet.machines
    .toSorted((a, b) => byName(a.name, b.name))
    .map((machine) => {
      const projects = (projectsOn.get(machine.name) ?? []).toSorted((a, b) =>
        byName(a.name, b.name)
      );

      const { host, name, state, tailscale } = machine;

      const held = heldBy(
        host?.ports ?? machine,
        host?.ports,
        unitsIn(host?.services ?? []),
        host?.databases,
        name,
        state,
        tailscale?.ip ?? null,
        hostnamesOf(machine),
        projects.length,
        ...projects
      );

      return siteOf(machine, held);
    });

  return {
    sites,
    lines: sites.flatMap(({ lines }) => lines),
    things: new Map<string, Thing>(
      sites.flatMap(({ machine, things }) =>
        [machine, ...things].map((thing) => [thing.id, thing] as const)
      )
    ),
  } satisfies Graph;
};

/** Which way to walk from a thing: to what it needs, or to what needs it. */
export type Way = "neededBy" | "needs";

/**
 * Everything the thing `id` needs, or everything that needs it, however far away, without the thing
 * itself. Each is there once and in one order, whichever way the hub listed them.
 */
export const walk = ({ lines, things }: Graph, id: string, way: Way) => {
  const next = Map.groupBy(
    lines.filter(({ holds }) => holds),
    ({ from, to }) => (way === "needs" ? from : to)
  );

  const seen = new Set([id]);

  for (const at of seen) {
    for (const { from, to } of next.get(at) ?? []) {
      seen.add(way === "needs" ? to : from);
    }
  }

  seen.delete(id);

  return [...seen].flatMap((each) => things.get(each) ?? []).toSorted(inOrder);
};

const portWords = ({ port, protocol }: { port: number; protocol: string }) =>
  `${port}/${protocol}`;

const wordsOf = (thing: Thing) =>
  thing.kind === "service"
    ? `${thing.name} ${thing.of.sockets.map(portWords).join(" ")}`
    : thing.name;

/** The things on `site` a search for `words` finds, by name or port, or null where it finds none. */
export const foundOn = ({ machine, things }: Site, words: string) => {
  const found = [machine, ...things].filter((thing) =>
    wordsOf(thing).toLocaleLowerCase("en").includes(words)
  );

  return found.length === 0 ? null : new Set(found.map(({ id }) => id));
};
