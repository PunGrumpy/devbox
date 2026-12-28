import { countText, listed } from "@/lib/count";
import { countWords, isUnread } from "@/lib/host";
import { isTailscaleOnly, t3Answers } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { interfaceIn, REACHES, REACH_LABEL } from "@/lib/reach";
import type { Reach, Socket } from "@/lib/reach";
import { listedSockets } from "@/lib/services";
import { THING_KINDS, walk } from "@/lib/topology";
import type { Graph, Site, Thing } from "@/lib/topology";

/** Each reach in running words, after how many things have it. */
export const REACH_WORDS = {
  every: "on every address",
  machine: "on this machine only",
  some: "on some addresses",
  tailnet: "on Tailscale",
} satisfies Record<Reach, string>;

/** How the hub knows of a machine, in the order the page counts them. */
export const ANSWERS = ["answers", "tailscale", "silent"] as const;

export type Answer = (typeof ANSWERS)[number];

const ANSWER_LABEL = {
  answers: ["answers the hub", "answer the hub"],
  silent: ["does not report", "do not report"],
  tailscale: ["on Tailscale only", "on Tailscale only"],
} satisfies Record<Answer, readonly [string, string]>;

/** How many machines the hub hears from in one way: `3 answer the hub`. */
export const answersText = (count: number, answer: Answer) =>
  `${countText(count)} ${ANSWER_LABEL[answer][count === 1 ? 0 : 1]}`;

/** How the hub hears from `machine`, and what of it answers. */
export const answerOf = (machine: Machine) => {
  if (isTailscaleOnly(machine)) {
    return { answer: "tailscale" as const, by: "Tailscale only" };
  }

  const hasDaemon = machine.daemon !== undefined || machine.spoke !== null;

  if (machine.state === "online" && hasDaemon) {
    return { answer: "answers" as const, by: "Daemon answers" };
  }

  return t3Answers(machine)
    ? { answer: "answers" as const, by: "T3 Code answers" }
    : { answer: "silent" as const, by: "Not reporting" };
};

/** What the page calls a kind of thing, before its name. */
export const KIND_LABEL = {
  database: "Database",
  domain: "Domain",
  machine: "Machine",
  project: "Project",
  service: "Service",
} satisfies Record<Thing["kind"], string>;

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
  /** `why` in a few words, for a line that has the machine's name and state already. */
  readonly brief: string;
  readonly why: string;
}

const unknownWhy = (machine: Machine) => {
  const { name, spoke, state } = machine;

  if (isTailscaleOnly(machine)) {
    return {
      brief: "Tailscale only.",
      why: `The hub knows ${name} only from Tailscale, and not what runs on it.`,
    };
  }

  if (state === "offline") {
    return {
      brief: "Never told what runs on it.",
      why: `${name} is offline, and never told the hub what runs on it.`,
    };
  }

  return spoke === null
    ? {
        brief: t3Answers(machine)
          ? "T3 Code answers, but no daemon."
          : "No daemon reports.",
        why: `No daemon on ${name} reports to the hub, so it does not know what runs there.`,
      }
    : {
        brief: "Its daemon is not root.",
        why: `The daemon on ${name} does not run as root, so it cannot tell the hub all that runs there.`,
      };
};

/** What stands in the place of the things on a machine that has told of none, or null where one has. */
export const unknownOn = (machine: Machine) =>
  machine.host === undefined
    ? ({
        canInstall: machine.kind !== "windows" && machine.kind !== "mac",
        ...unknownWhy(machine),
      } satisfies Unknown)
    : null;

/** What the map says where a machine that reports has nothing that listens on it, or null where it has. */
export const silenceOn = ({ machine: { of }, things }: Site) => {
  if (of.host === undefined || things.some(({ kind }) => kind === "service")) {
    return null;
  }

  return isUnread(of.host, "ports") || !listedSockets(of.host)
    ? `The daemon on ${of.name} could not list its sockets, so the hub does not know what listens there.`
    : `Nothing listens on ${of.name}.`;
};

/** A port as people write it, with its protocol where that is not TCP. */
export const portText = ({
  port,
  protocol,
}: Pick<Socket, "port" | "protocol">) =>
  protocol === "tcp" ? `:${port}` : `:${port}/${protocol}`;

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

const domainDoors = (graph: Graph, { lines }: Site, { id }: Thing) => {
  const names = lines.flatMap(({ from, kind, to }) =>
    kind === "serves" && to === id ? [graph.things.get(from)?.name ?? ""] : []
  );

  return names.length === 0
    ? []
    : [doorTo("The internet", names, { isTyped: true })];
};

const ONLY_HERE = REACH_LABEL.machine;

/** From where `thing` on `site` can be reached, the widest first. */
export const doorsOf = (graph: Graph, site: Site, thing: Thing) => {
  switch (thing.kind) {
    case "machine": {
      const { tailscale } = thing.of;

      return [
        ...domainDoors(graph, site, thing),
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
      return [doorTo(ONLY_HERE, ["Projects connected to it"])];
    }

    case "project": {
      const doors = domainDoors(graph, site, thing);

      return doors.length === 0 ? [doorTo(ONLY_HERE, ["No domain"])] : doors;
    }

    default: {
      return thing satisfies never;
    }
  }
};
