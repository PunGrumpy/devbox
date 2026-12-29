import type {
  DatabaseThing,
  DomainThing,
  Graph,
  Outside,
  ProjectThing,
  ServiceThing,
  Site,
  Stand,
  Thing,
} from "@/lib/topology";
import { OUTSIDES } from "@/lib/topology";
import {
  frontOn,
  isOnTailnet,
  litOf,
  machineIdOf,
  mayBeOpen,
  partsOf,
} from "@/lib/topology-links";
import type { Link, Look } from "@/lib/topology-links";
import {
  isBroken,
  isFromGithub,
  outsideLabel,
  someOf,
  storeOf,
  wireOf,
  zoneIdOf,
} from "@/lib/topology-scene";
import type { Wire } from "@/lib/topology-scene";
import { portText } from "@/lib/topology-words";

/** One step of the way to a thing. Two that happen side by side have the same number. */
export interface Step {
  readonly number: number;
  /** The thing on the map that wears the number. */
  readonly on: string;
  readonly text: string;
  readonly trouble: Stand["trouble"];
}

/** How a person or another thing comes to what is picked, and every line of that way. */
export interface Way {
  /** What stays bright on the map, by id. */
  readonly ids: ReadonlySet<string>;
  readonly steps: readonly Step[];
  readonly wires: readonly Wire[];
}

type Course = Omit<Way, "ids">;

const NOWHERE: Course = { steps: [], wires: [] };

const PORTS_SAID = 3;

const stepOn = (
  number: number,
  on: string,
  text: string,
  trouble: Step["trouble"] = null
) => ({ number, on, text, trouble }) satisfies Step;

const lookTo = (thing: Thing) =>
  isBroken(thing) ? ("broken" satisfies Look) : ("known" satisfies Look);

const joined = (courses: readonly Course[]) =>
  ({
    steps: courses.flatMap(({ steps }) => steps),
    wires: courses.flatMap(({ wires }) => wires),
  }) satisfies Course;

const portsOf = ({ of: { reach, sockets } }: ServiceThing) => {
  const ports = new Set(
    sockets.flatMap((socket) =>
      socket.reach === reach ? [portText(socket)] : []
    )
  );

  return someOf([...ports], PORTS_SAID);
};

const domainsOf = ({ lines, things }: Site, { id }: Thing) => {
  const own = new Set(
    lines.flatMap(({ from, kind, to }) =>
      kind === "serves" && to === id ? [from] : []
    )
  );

  return things.flatMap(({ id: each, name }) => (own.has(each) ? [name] : []));
};

const projectsOn = (
  { things }: Pick<Site, "things">,
  isWanted: (project: ProjectThing) => boolean
) =>
  things.filter(
    (thing): thing is ProjectThing =>
      thing.kind === "project" && isWanted(thing)
  );

const answerOf = ({ isUp, name, standing: { kind } }: ProjectThing) => {
  if (isUp) {
    return `${name} answers`;
  }

  if (kind === "down") {
    return `${name} does not run, so visitors get an error`;
  }

  return kind === "silent"
    ? `${name} does not answer, so visitors get an error`
    : `No release of ${name} is live yet, so visitors get an error`;
};

const proxyText = ({ name, of }: ServiceThing, machine: string) => {
  const who = of.name === "devbox-proxy" ? "The proxy" : name;

  return `${who} on ${machine} takes it`;
};

const visitorsTo = (
  site: Site,
  projects: readonly ProjectThing[],
  domains = projects.flatMap((project) => domainsOf(site, project))
) => {
  const { machine, things } = site;
  const id = frontOn(site);

  const front = things.find(
    (thing): thing is ServiceThing =>
      thing.kind === "service" && thing.id === id
  );

  const opens = stepOn(
    1,
    "internet",
    `Someone on the internet opens ${someOf(domains)}`
  );

  if (front === undefined) {
    return {
      steps: [
        opens,
        ...projects.map((project) =>
          stepOn(2, project.id, answerOf(project), project.trouble)
        ),
      ],
      wires: [
        wireOf("internet", zoneIdOf(machine.id, "every"), "known", false),
      ],
    } satisfies Course;
  }

  return {
    steps: [
      opens,
      stepOn(
        2,
        front.id,
        `${proxyText(front, machine.name)}, on ${portsOf(front)}`,
        front.trouble
      ),
      ...projects.map((project) =>
        stepOn(3, project.id, answerOf(project), project.trouble)
      ),
    ],
    wires: [
      wireOf("internet", front.id, "known", false),
      ...projects.map((project) =>
        wireOf(front.id, project.id, lookTo(project), false)
      ),
    ],
  } satisfies Course;
};

const lastOf = ({ steps }: Course) => steps.at(-1)?.number ?? 0;

const basesOf = ({ lines, things }: Site, { id }: ProjectThing) => {
  const used = new Set(
    lines.flatMap(({ from, holds, kind, to }) =>
      kind === "uses" && holds && from === id ? [to] : []
    )
  );

  return things.filter((thing) => used.has(thing.id));
};

const toProject = (site: Site, project: ProjectThing) => {
  const { machine } = site;

  const came =
    domainsOf(site, project).length === 0
      ? {
          steps: [
            stepOn(1, project.id, `${project.name} runs on ${machine.name}`),
          ],
          wires: [],
        }
      : visitorsTo(site, [project]);

  const bases = basesOf(site, project);

  return joined([
    came,
    {
      steps: bases.map((base) =>
        stepOn(
          lastOf(came) + 1,
          base.id,
          `${project.name} uses ${base.name} on ${machine.name}`,
          base.trouble
        )
      ),
      wires: bases.map((base) =>
        wireOf(
          project.id,
          base.id,
          isBroken(project) || isBroken(base) ? "broken" : "known",
          false
        )
      ),
    },
  ]);
};

const toDatabase = (site: Site, database: DatabaseThing) => {
  const { machine } = site;

  const users = projectsOn(site, (project) =>
    basesOf(site, project).some(({ id }) => id === database.id)
  );

  if (users.length === 0) {
    return NOWHERE;
  }

  const { inside = [], visited = [] } = Object.groupBy(users, (user) =>
    domainsOf(site, user).length > 0 ? "visited" : "inside"
  );

  const came = visited.length === 0 ? NOWHERE : visitorsTo(site, visited);
  const at = Math.max(1, lastOf(came));
  const names = someOf(users.map(({ name }) => name));

  return joined([
    came,
    {
      steps: [
        ...inside.map((user) =>
          stepOn(at, user.id, `${user.name} runs on ${machine.name}`)
        ),
        stepOn(
          at + 1,
          database.id,
          database.isUp
            ? `${database.name} keeps the data of ${names}`
            : `${database.name} does not run, and keeps the data of ${names}`,
          database.trouble
        ),
      ],
      wires: users.map((user) =>
        wireOf(
          user.id,
          database.id,
          isBroken(user) || isBroken(database) ? "broken" : "known",
          false
        )
      ),
    },
  ]);
};

const placedName = ({ kind, machine, name }: Thing) =>
  kind === "machine" ? name : `${name} on ${machine}`;

const talkersTo = (
  { things }: Graph,
  links: readonly Link[],
  { id }: ServiceThing
) =>
  links.flatMap(({ from, kind, to }) => {
    const thing = things.get(from);

    return kind === "talks" && to === id && thing !== undefined ? [thing] : [];
  });

const REACHED_THERE = new Set(["every", "tailnet"]);

const toService = (
  graph: Graph,
  links: readonly Link[],
  { site, thing }: { site: Site; thing: ServiceThing }
) => {
  const { id, name, of } = thing;
  const { machine } = site;

  if (id === frontOn(site)) {
    return visitorsTo(
      site,
      projectsOn(site, (project) => domainsOf(site, project).length > 0)
    );
  }

  const talkers = talkersTo(graph, links, thing);
  const spoken = new Set(talkers.map((each) => each.id));

  const visitor =
    REACHED_THERE.has(of.reach) && thing.isUp && isOnTailnet(machine)
      ? partsOf(graph).devices.find(
          (device) => isOnTailnet(device) && !spoken.has(device.id)
        )
      : undefined;

  const steps = [
    ...talkers.map((each) =>
      stepOn(1, each.id, `${placedName(each)} talks with it`)
    ),
    ...(visitor === undefined
      ? []
      : [stepOn(1, visitor.id, `${visitor.name}, over Tailscale`)]),
    ...(mayBeOpen(thing)
      ? [
          stepOn(
            1,
            "internet",
            "Anyone on the internet, if no firewall stops it"
          ),
        ]
      : []),
  ];

  if (steps.length === 0) {
    return NOWHERE;
  }

  return {
    steps: [
      ...steps,
      stepOn(
        2,
        id,
        thing.isUp
          ? `${name} on ${machine.name} listens on ${portsOf(thing)}`
          : `${name} on ${machine.name} does not run`,
        thing.trouble
      ),
    ],
    wires: [
      ...talkers.map((each) => wireOf(each.id, id, "known", false)),
      ...(visitor === undefined ? [] : [wireOf(visitor.id, id, "may")]),
      ...(mayBeOpen(thing) ? [wireOf("internet", id, "may")] : []),
    ],
  } satisfies Course;
};

const toDomain = (site: Site, { id, name }: DomainThing) => {
  const { lines, machine } = site;

  const served = new Set(
    lines.flatMap(({ from, kind, to }) =>
      kind === "serves" && from === id ? [to] : []
    )
  );

  const projects = projectsOn(site, (project) => served.has(project.id));

  return projects.length > 0
    ? visitorsTo(site, projects, [name])
    : ({
        steps: [
          stepOn(1, "internet", `Someone on the internet opens ${name}`),
          stepOn(
            2,
            id,
            `Cloudflare takes it to ${machine.name} by a tunnel. The hub does not know where on ${machine.name} it ends`
          ),
        ],
        wires: [wireOf("internet", id, "known", false)],
      } satisfies Course);
};

const fromGithub = ({ sites }: Graph) => {
  const builders = sites.flatMap((site) => {
    const built = projectsOn(site, ({ of }) => isFromGithub(of));

    return built.length === 0
      ? []
      : [{ machine: site.machine, names: built.map(({ name }) => name) }];
  });

  if (builders.length === 0) {
    return NOWHERE;
  }

  return {
    steps: [
      stepOn(1, "github", "GitHub holds the code"),
      ...builders.map(({ machine: { id, name }, names }) =>
        stepOn(2, id, `${name} takes it to deploy ${someOf(names)}`)
      ),
    ],
    wires: builders.map(({ machine: { id } }) =>
      wireOf("github", id, "known", false)
    ),
  } satisfies Course;
};

const toStore = ({ sites }: Graph, store: Outside) => {
  const senders = sites.flatMap(({ machine }) =>
    storeOf(machine.of) === store
      ? [{ hasFailed: machine.of.backup?.last === "failed", machine }]
      : []
  );

  if (senders.length === 0) {
    return NOWHERE;
  }

  return {
    steps: [
      ...senders.map(({ hasFailed, machine: { id, name } }) =>
        stepOn(
          1,
          id,
          hasFailed
            ? `The last backup of the agents’ memory on ${name} failed`
            : `${name} sends the memory of its agents`,
          hasFailed ? "failed" : null
        )
      ),
      stepOn(2, store, `${outsideLabel(store)} keeps the copies`),
    ],
    wires: senders.map(({ hasFailed, machine: { id } }) =>
      wireOf(id, store, hasFailed ? "broken" : "known", false)
    ),
  } satisfies Course;
};

const courseTo = (graph: Graph, links: readonly Link[], id: string) => {
  const outside = OUTSIDES.find((each) => each === id);

  if (outside !== undefined) {
    return outside === "github" ? fromGithub(graph) : toStore(graph, outside);
  }

  const thing = graph.things.get(id);

  const site = graph.sites.find(
    ({ machine }) => machine.name === thing?.machine
  );

  if (thing === undefined || site === undefined || !site.machine.isUp) {
    return NOWHERE;
  }

  switch (thing.kind) {
    case "database": {
      return toDatabase(site, thing);
    }

    case "domain": {
      return toDomain(site, thing);
    }

    case "machine": {
      return NOWHERE;
    }

    case "project": {
      return toProject(site, thing);
    }

    case "service": {
      return toService(graph, links, { site, thing });
    }

    default: {
      return thing satisfies never;
    }
  }
};

const machineOf = ({ things }: Graph, end: string) => {
  const [on = end] = end.split("#");
  const thing = things.get(on);

  return thing === undefined ? null : machineIdOf(thing.machine);
};

const wiresAt = (graph: Graph, drawn: readonly Wire[], id: string) => {
  const wires = drawn.filter(({ look }) => look !== null);

  if (id === "internet") {
    const led = new Set(
      wires.flatMap(({ from, to }) => (from === id ? [to] : []))
    );

    return wires.filter(
      ({ from, to }) =>
        from === id ||
        (led.has(from) && graph.things.get(to)?.kind === "project")
    );
  }

  const isAt = (end: string) => end === id || machineOf(graph, end) === id;

  return wires.filter(({ from, to }) => isAt(from) || isAt(to));
};

/**
 * The way to the thing `id` in numbered steps, and all that belongs to it. A machine, a device and
 * a way in are no end of a way, so they have no steps and only the lines of `drawn` that they are at.
 */
export const wayTo = (
  graph: Graph,
  links: readonly Link[],
  { drawn, id }: { drawn: readonly Wire[]; id: string }
) => {
  const { steps, wires } = courseTo(graph, links, id);
  const all = steps.length > 0 ? wires : wiresAt(graph, drawn, id);

  return {
    ids: new Set([
      id,
      ...(litOf(graph, links, id)?.ids ?? []),
      ...steps.map(({ on }) => on),
      ...all.flatMap(({ from, to }) => [from, to]),
    ]),
    steps: steps.toSorted((a, b) => a.number - b.number),
    wires: all,
  } satisfies Way;
};

/** What the panel calls the way of what is picked. */
export const wayTitle = (id: string) => {
  if (id === "github") {
    return "What comes from it";
  }

  return OUTSIDES.some((each) => each === id)
    ? "What goes there"
    : "The way to it";
};
