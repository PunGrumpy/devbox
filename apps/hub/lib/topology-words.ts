import { listed } from "@/lib/count";
import { countWords, isUnread, neverRead } from "@/lib/host";
import { isTailscaleOnly, t3Answers } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";
import { interfaceIn, REACHES } from "@/lib/reach";
import type { Listener, Reach, Socket } from "@/lib/reach";
import { REACH_LABEL } from "@/lib/reach-words";
import { remember } from "@/lib/same";
import { listedSockets } from "@/lib/services";
import { THING_KINDS, walk } from "@/lib/topology";
import type { Graph, Site, Thing, WayIn } from "@/lib/topology";
import { isOnTailnet } from "@/lib/topology-links";
import type { Link } from "@/lib/topology-links";

/** What the page calls a kind of thing, before its name. */
export const KIND_LABEL = {
  database: "Database",
  domain: "Domain",
  machine: "Machine",
  project: "Project",
  service: "Service",
} satisfies Record<Thing["kind"], string>;

/** What the map calls a way in. */
export const WAY_LABEL = {
  internet: "Internet",
  tailscale: "Tailscale",
} satisfies Record<WayIn, string>;

/** How many of each kind `things` are, in running words: `2 projects and 3 domains`. */
export const countsText = (things: readonly Pick<Thing, "kind">[]) =>
  listed(
    THING_KINDS.flatMap((kind) => {
      const count = things.filter((thing) => thing.kind === kind).length;

      return count === 0 ? [] : [countWords(count, kind)];
    })
  );

const isAre = (count: number, one: string, many: string) =>
  count === 1 ? one : many;

const endsText = (graph: Graph, { id, name }: Thing) => {
  const ends = walk(graph, id, "needs")
    .flatMap((need) => (need.kind === "database" ? [] : [need.name]))
    .toReversed();

  return `${name} stops when ${ends.join(" or ")} does.`;
};

const downText = (thing: Thing, needing: number) => {
  const { kind, machine, name, text } = thing;

  if (text !== "Offline") {
    const does =
      kind === "project" && thing.standing.kind === "silent"
        ? "does not answer"
        : "does not run";

    return needing === 0
      ? `${name} ${does} now, and nothing the hub knows of needs it.`
      : `${name} ${does} now.`;
  }

  return kind === "machine"
    ? `${name} is offline.`
    : `${machine} is offline, so the hub does not know how ${name} stands.`;
};

const neededText = (needing: readonly Thing[]) =>
  needing.length === 0
    ? ""
    : ` ${countsText(needing)} ${isAre(needing.length, "needs", "need")} it.`;

const loneText = ({ kind, machine, name }: Thing, isKnown: boolean) => {
  if (kind === "service" || !isKnown) {
    return kind === "service"
      ? `The hub does not know what uses ${name}. It stops when ${machine} does.`
      : `The hub does not know what would stop with ${name}.`;
  }

  return `Nothing else the hub knows of stops with ${name}.`;
};

const lostText = (
  { kind, name }: Thing,
  lost: readonly Thing[],
  down: readonly Thing[]
) => {
  const does =
    kind === "database" ? "may stop" : isAre(lost.length, "stops", "stop");

  return [
    `If ${name} stops, ${countsText(lost)} ${does} with it.`,
    ...(down.length === 0
      ? []
      : [
          `${countsText(down)} ${isAre(down.length, "is", "are")} down already.`,
        ]),
  ].join(" ");
};

const hubText = (thing: Thing) =>
  thing.kind === "machine" && thing.of.here
    ? " The hub runs on it, so this page stops too."
    : "";

/**
 * What stops with `thing`, in words: what runs now, and apart from that what is down without it.
 * What a project does without its database is its own affair, so of that it says what may happen.
 */
export const stopText = (graph: Graph, thing: Thing) => {
  if (thing.kind === "domain" && thing.isUp) {
    return endsText(graph, thing);
  }

  const needing = walk(graph, thing.id, "neededBy");

  if (!thing.isUp) {
    return `${downText(thing, needing.length)}${neededText(needing)}`;
  }

  const lost = needing.filter(({ isUp }) => isUp);

  if (lost.length === 0) {
    return `${loneText(thing, thing.kind !== "machine" || thing.of.host !== undefined)}${neededText(needing)}${hubText(thing)}`;
  }

  const down = needing.filter(({ isUp }) => !isUp);

  return `${lostText(thing, lost, down)}${hubText(thing)}`;
};

/** Why the hub cannot say what runs on a machine, and whether devboxd there would tell it. */
export interface Unknown {
  readonly canInstall: boolean;
  readonly why: string;
}

const unknownWhy = (machine: Machine) => {
  const { name, spoke, state } = machine;

  if (isTailscaleOnly(machine)) {
    return `The hub knows ${name} only from Tailscale, and not what runs on it.`;
  }

  if (state === "offline") {
    return `${name} is offline, and never told the hub what runs on it.`;
  }

  if (machine.hostPassedOver !== undefined) {
    return neverRead(name);
  }

  if (spoke !== null) {
    return `The daemon on ${name} does not run as root, so it cannot tell the hub all that runs there.`;
  }

  return t3Answers(machine)
    ? `T3 Code on ${name} answers, but no daemon there tells the hub what else runs.`
    : `No daemon on ${name} reports to the hub, so it does not know what runs there.`;
};

/** What stands in the place of the things on a machine that has told of none, or null where one has. */
export const unknownOn = (machine: Machine) =>
  machine.host === undefined
    ? ({
        canInstall:
          machine.hostPassedOver === undefined &&
          machine.kind !== "windows" &&
          machine.kind !== "mac",
        why: unknownWhy(machine),
      } satisfies Unknown)
    : null;

const isSilent = ({ machine: { of }, things }: Site) =>
  of.host !== undefined && !things.some(({ kind }) => kind === "service");

const hasListed = (host: Host) =>
  !isUnread(host, "ports") && listedSockets(host);

/** What the map says where a machine that reports has nothing that listens on it, or null where it has. */
export const silenceOn = (site: Site) => {
  const { host, name } = site.machine.of;

  if (host === undefined || !isSilent(site)) {
    return null;
  }

  return hasListed(host)
    ? `Nothing listens on ${name}.`
    : `The daemon on ${name} could not list the ports in use there, so the hub does not know what listens on it.`;
};

/** What a machine's card says in the place of the rows the hub cannot give it, in a few words. */
export const notesOn = (site: Site) => {
  const { host } = site.machine.of;

  if (host === undefined) {
    return ["What runs here is not known"];
  }

  if (!isSilent(site)) {
    return [];
  }

  return [hasListed(host) ? "Nothing listens here" : "Its ports are not known"];
};

const openOn = (thing: Thing | undefined) =>
  thing?.kind === "service"
    ? thing.of.sockets.filter(({ reach }) => reach === "every").length
    : 0;

/** What the card of the internet says it leads to, as counts. */
export const internetNotes = (
  { things }: Pick<Graph, "things">,
  links: readonly Link[]
) => {
  const leading = links.filter(({ from }) => from === "internet");
  const known = leading.filter(({ look }) => look !== "may").length;

  const open = leading.reduce(
    (sum, { look, to }) => sum + (look === "may" ? openOn(things.get(to)) : 0),
    0
  );

  return known + open === 0
    ? ["No way in that the hub knows"]
    : [
        ...(known === 0 ? [] : [countWords(known, "domain")]),
        ...(open === 0 ? [] : [`${countWords(open, "port")} may be open`]),
      ];
};

/** A port as people write it, with its protocol where that is not TCP. */
export const portText = ({
  port,
  protocol,
}: Pick<Socket, "port" | "protocol">) =>
  protocol === "tcp" ? `:${port}` : `:${port}/${protocol}`;

const PORTS_SHOWN = 3;

/** The first ports of `listener` from where it can be reached the widest, and how many more it has. */
export const portsText = ({ reach, sockets }: Listener) => {
  const shown = sockets
    .filter((socket) => socket.reach === reach)
    .slice(0, PORTS_SHOWN);

  return {
    more: sockets.length - shown.length,
    shown: shown.map(portText).join(" "),
  };
};

const SERVICE_REACH = {
  every: "The internet may reach it",
  machine: REACH_LABEL.machine,
  some: "On some addresses only",
  tailnet: "Over Tailscale only",
} satisfies Record<Reach, string>;

const domainsBy = remember((lines: Site["lines"], things: Site["things"]) => {
  const names = new Map(things.map(({ id, name }) => [id, name]));

  return Map.groupBy(
    lines.flatMap(({ from, kind, to }) =>
      kind === "serves" ? [{ name: names.get(from) ?? "", to }] : []
    ),
    ({ to }) => to
  );
});

const domainsOf = ({ lines, things }: Site, id: string) =>
  (domainsBy(lines, things).get(id) ?? []).map(({ name }) => name);

const usersOf = ({ lines, things }: Site, id: string) =>
  things.flatMap((thing) =>
    lines.some(
      ({ from, holds, kind, to }) =>
        holds && kind === "uses" && from === thing.id && to === id
    )
      ? [thing.name]
      : []
  );

/** Who reaches `thing` on `site`, in a few words: what the lines to its row say. Null for nobody. */
export const reachedText = (site: Site, thing: Thing) => {
  switch (thing.kind) {
    case "machine": {
      return thing.isUp && thing.of.tailscale?.online === true
        ? "Over Tailscale"
        : null;
    }

    case "service": {
      return SERVICE_REACH[thing.of.reach];
    }

    case "domain": {
      return "Anyone on the internet";
    }

    case "database": {
      const users = usersOf(site, thing.id);

      return users.length === 0
        ? "No project is connected to it"
        : `Only ${listed(users)}`;
    }

    case "project": {
      const domains = domainsOf(site, thing.id);

      return domains.length === 0
        ? "No domain leads to it"
        : `The internet, at ${listed(domains)}`;
    }

    default: {
      return thing satisfies never;
    }
  }
};

/** How something is reached: from where, and what to use there. */
export interface Door {
  readonly at: readonly string[];
  readonly from: string;
  /** Whether it listens on every address, which a firewall may still stop. */
  readonly isOpen: boolean;
  /** Whether `at` is what a person types. */
  readonly isTyped: boolean;
}

const doorTo = (
  from: string,
  at: readonly string[],
  { isOpen = false, isTyped = false } = {}
) => ({ at, from, isOpen, isTyped }) satisfies Door;

const addressText = (socket: Socket) =>
  socket.reach === "every" || socket.reach === "machine"
    ? portText(socket)
    : socket.addresses
        .map((address) => {
          const name = interfaceIn(address);

          return name === null
            ? `${address}${portText(socket)}`
            : `${portText(socket)} on ${name}`;
        })
        .join(", ");

const byReach = (
  atOf: (reach: Reach) => readonly string[],
  { isTyped }: { isTyped: boolean }
) =>
  REACHES.flatMap((reach) => {
    const at = atOf(reach);

    return at.length === 0
      ? []
      : [
          doorTo(REACH_LABEL[reach], at, {
            isOpen: reach === "every",
            isTyped,
          }),
        ];
  });

const machineDoors = ({ things }: Site) =>
  byReach(
    (reach) => {
      const count = things.filter(
        (thing) => thing.kind === "service" && thing.of.reach === reach
      ).length;

      return count === 0 ? [] : [countWords(count, "service")];
    },
    { isTyped: false }
  );

const domainDoors = (site: Site, { id }: Thing) => {
  const names = domainsOf(site, id);

  return names.length === 0
    ? []
    : [doorTo("The internet", names, { isTyped: true })];
};

const ONLY_HERE = REACH_LABEL.machine;

/** From where `thing` on `site` can be reached, the widest first. */
export const doorsOf = (site: Site, thing: Thing) => {
  switch (thing.kind) {
    case "machine": {
      const { tailscale } = thing.of;

      return [
        ...domainDoors(site, thing),
        ...machineDoors(site),
        ...(tailscale === null
          ? []
          : [
              doorTo("Its name on Tailscale", [tailscale.dns], {
                isTyped: true,
              }),
            ]),
      ];
    }

    case "service": {
      const { sockets } = thing.of;

      return byReach(
        (reach) =>
          sockets.flatMap((socket) =>
            socket.reach === reach ? [addressText(socket)] : []
          ),
        { isTyped: true }
      );
    }

    case "domain": {
      return [doorTo("The internet", [thing.href], { isTyped: true })];
    }

    case "database": {
      const users = usersOf(site, thing.id);

      return [
        doorTo(ONLY_HERE, users.length === 0 ? ["No project yet"] : users),
      ];
    }

    case "project": {
      const doors = domainDoors(site, thing);

      return doors.length === 0 ? [doorTo(ONLY_HERE, ["No domain"])] : doors;
    }

    default: {
      return thing satisfies never;
    }
  }
};

const PEERS_NAMED = 2;

const HEARD_THERE: ReadonlySet<Reach> = new Set(["every", "tailnet"]);

const isHeardThere = (thing: Thing) =>
  thing.kind === "service"
    ? thing.isUp && HEARD_THERE.has(thing.of.reach)
    : thing.kind === "machine";

/**
 * Which other machines and devices are on the tailnet now, so that they can reach `thing` over it,
 * or null where it is not reached that way.
 */
export const peersText = ({ sites }: Graph, thing: Thing) => {
  const on = sites.find(({ machine }) => machine.name === thing.machine);

  if (!isHeardThere(thing) || on === undefined || !isOnTailnet(on.machine)) {
    return null;
  }

  const peers = sites.flatMap(({ machine }) =>
    machine !== on.machine && isOnTailnet(machine) ? [machine.name] : []
  );

  if (peers.length === 0) {
    return "Nothing else on it is online";
  }

  const rest = peers.length - PEERS_NAMED;

  return listed(
    rest > 0 ? [...peers.slice(0, PEERS_NAMED), `${rest} more`] : peers
  );
};
