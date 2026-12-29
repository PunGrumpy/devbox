import { hasMark, serviceBrand } from "@/lib/brands";
import { databaseStanding, isBackupFailed } from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { fullestDisk, storageOf } from "@/lib/disks";
import { hostnameIn, STATE_LABEL } from "@/lib/machines";
import type { Database, Host, Level, Machine, Snapshot } from "@/lib/machines";
import {
  addressOf,
  certificateText,
  isSettled,
  standingOf,
} from "@/lib/projects";
import type { Domain, Project, Standing } from "@/lib/projects";
import { listenersOn, unitsIn, widest } from "@/lib/reach";
import type { Listener, Socket } from "@/lib/reach";
import { remember } from "@/lib/same";
import { stateOf } from "@/lib/services";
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

/** The two ways in to a machine that are no machine: each has a card on the map, and an address. */
export const WAYS_IN = ["internet", "tailscale"] as const;

export type WayIn = (typeof WAYS_IN)[number];

/**
 * What stands outside every machine and is no way in: where the code of the projects comes from,
 * and the kinds of places the backups of the agents' memory go to.
 */
export const OUTSIDES = ["github", "r2", "s3", "repository"] as const;

export type Outside = (typeof OUTSIDES)[number];

/** What an address of the map picks: a thing, a way in, or what stands outside. */
export type PickName = ThingName | { readonly kind: Outside | WayIn };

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

type LineKind = "comes by" | "runs on" | "serves" | "uses";

/** One thing needs another: the first ends where the second does. */
export interface Line {
  readonly from: string;
  /**
   * Whether the one has the other now. It does not while they are still being connected or taken
   * apart, or once that was cut off.
   */
  readonly holds: boolean;
  readonly kind: LineKind;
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

/** What the map knows a pick by: a way in by its own name, which no thing has. */
export const pickIdOf = (pick: PickName) =>
  "machine" in pick ? idOf(pick) : pick.kind;

/** What names `thing` in an address. A service goes by its unit there, which no process shares. */
export const nameOf = (thing: Thing) => {
  const { kind, machine, name } = thing;

  return {
    kind,
    machine,
    name: kind === "service" ? (thing.of.unit ?? thing.of.name) : name,
  } satisfies ThingName;
};

const inOrder = (a: Thing, b: Thing) =>
  THING_KINDS.indexOf(a.kind) - THING_KINDS.indexOf(b.kind) ||
  byName(a.name, b.name) ||
  byName(a.machine, b.machine);

const AWAY = { isUp: false, text: "Offline", trouble: null } satisfies Stand;

type Trouble = Stand["trouble"];

const LEVEL_TROUBLE = {
  high: "failed",
  ok: null,
  warning: "look",
} satisfies Record<Level, Trouble>;

const machineStand = (machine: Machine) => {
  const { state } = machine;
  const isUp = state === "online";
  const disk = isUp ? fullestDisk(storageOf(machine)?.disks ?? []) : null;
  const trouble = disk === null ? null : LEVEL_TROUBLE[disk.meter.level];

  return {
    text:
      disk === null || trouble === null
        ? STATE_LABEL[state]
        : `Disk ${disk.meter.percent} full`,
    isUp,
    trouble,
  } satisfies Stand;
};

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
  const isUp = database.running && database.image !== null;

  return standing === "up" && isBackupFailed(database)
    ? ({ text: "Last backup failed", trouble: "look", isUp } satisfies Stand)
    : ({
        text: databaseStandingText(database),
        trouble: TROUBLE.get(DATABASE_STANDING[standing].mark) ?? null,
        isUp,
      } satisfies Stand);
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

const brokenIn = (services: Host["services"]) =>
  services
    .flatMap((service) => {
      const { group, tone, word } = stateOf(service);

      return group === "problem"
        ? [`${tone === "urgent" ? "failed" : "look"} ${word} ${service.unit}`]
        : [];
    })
    .toSorted()
    .join("\n");

const LISTENS = {
  isUp: true,
  text: "Listening",
  trouble: null,
} satisfies Stand;

const standsIn = (broken: string) =>
  new Map<string, Stand>(
    broken
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [trouble = "", text = "", unit = ""] = line.split(" ");

        return [
          unit,
          { isUp: false, trouble: TROUBLE.get(trouble) ?? null, text },
        ];
      })
  );

const unheard = (
  stands: ReadonlyMap<string, Stand>,
  listeners: readonly Listener[]
) => {
  const heard = new Set(listeners.map(({ unit }) => unit));

  return [...stands.keys()].flatMap((unit) =>
    heard.has(unit)
      ? []
      : [
          {
            name: unit.replace(/\.service$/u, ""),
            reach: "machine",
            sockets: [],
            unit,
          } satisfies Listener,
        ]
  );
};

const labelOf = ({ name, unit }: Listener) => {
  const brand = serviceBrand(unit ?? name);

  return hasMark(brand) || brand.kind === "ssh" ? brand.name : name;
};

const serviceThing = (
  listener: Listener,
  { name, state }: Keeper,
  stand: Stand
) =>
  ({
    ...(state === "online" ? stand : AWAY),
    id: idOf({
      kind: "service",
      machine: name,
      name: listener.unit ?? listener.name,
    }),
    kind: "service",
    machine: name,
    name: labelOf(listener),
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

const PROXY = "devbox-proxy";
const DOCKER = new Set(["docker", "docker-proxy", "dockerd"]);
const WEB_PORTS = [443, 80];

const holding = (listeners: readonly Listener[], port: number) =>
  listeners.filter(({ sockets }) =>
    sockets.some(
      (socket) =>
        socket.port === port &&
        socket.protocol === "tcp" &&
        socket.reach !== "machine"
    )
  );

const frontIn = (listeners: readonly Listener[]) => {
  const port = WEB_PORTS.find((each) => holding(listeners, each).length > 0);
  const held = port === undefined ? [] : holding(listeners, port);

  return held.length === 1 ? (held[0] ?? null) : null;
};

const isWeb = ({ port }: Socket) => WEB_PORTS.includes(port);

const withReach = (listener: Listener, sockets: Listener["sockets"]) =>
  ({
    ...listener,
    reach: widest(sockets.map(({ reach }) => reach)),
    sockets,
  }) satisfies Listener;

const partedFront = (listeners: readonly Listener[]) => {
  const front = frontIn(listeners);

  if (front === null || !DOCKER.has(front.name)) {
    return { front, listeners };
  }

  const rest = front.sockets.filter((socket) => !isWeb(socket));

  const proxy = withReach(
    { ...front, name: PROXY, unit: null },
    front.sockets.filter(isWeb)
  );

  return {
    front: proxy,
    listeners: [
      ...listeners.flatMap((each) => {
        if (each !== front) {
          return [each];
        }

        return rest.length === 0 ? [] : [withReach(front, rest)];
      }),
      proxy,
    ],
  };
};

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
    broken: string,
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

    const heard = open === undefined ? [] : listenersOn(open, units, tailnet);

    const { front, listeners } = projects.some(
      ({ domains }) => domains.length > 0
    )
      ? partedFront(heard)
      : { front: null, listeners: heard };

    const stands = standsIn(broken);

    const services = [...listeners, ...unheard(stands, listeners)].map(
      (listener) =>
        serviceThing(
          listener,
          machine,
          stands.get(listener.unit ?? "") ?? LISTENS
        )
    );

    const things = new Map<string, Exclude<Thing, MachineThing>>(
      [
        ...served.flatMap(({ domains, project }) => [project, ...domains]),
        ...tunnels,
        ...databases,
        ...services,
      ].map((thing) => [thing.id, thing])
    );

    const proxy = services.find(({ of }) => of === front);

    const lines = [
      ...served.flatMap(({ domains, project }) =>
        [...new Set(domains.map(({ id }) => id))].flatMap((from) => [
          {
            from,
            holds: true,
            kind: "serves",
            to: project.id,
          } satisfies Line,
          ...(proxy === undefined
            ? []
            : [
                {
                  from,
                  holds: true,
                  kind: "comes by",
                  to: proxy.id,
                } satisfies Line,
              ]),
        ])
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
        brokenIn(host?.services ?? []),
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
    ? `${thing.name} ${thing.of.name} ${thing.of.sockets.map(portWords).join(" ")}`
    : thing.name;

/** What a search for `words` finds on the map, by id: a thing by its name or its port, or a way in. */
export const foundIn = ({ sites }: Pick<Graph, "sites">, words: string) =>
  new Set([
    ...WAYS_IN.filter((way) => way.includes(words)),
    ...sites.flatMap(({ machine, things }) =>
      [machine, ...things].flatMap((thing) =>
        wordsOf(thing).toLocaleLowerCase("en").includes(words) ? [thing.id] : []
      )
    ),
  ]);
