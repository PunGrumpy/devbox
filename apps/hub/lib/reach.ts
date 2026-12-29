import type { Host } from "@/lib/machines";

/** From where something that listens can be reached, by the address it listens on. The widest first. */
export const REACHES = ["every", "some", "tailnet", "machine"] as const;

export type Reach = (typeof REACHES)[number];

/** What the page calls each reach. */
export const REACH_LABEL = {
  every: "Every address",
  machine: "This machine only",
  some: "Some addresses",
  tailnet: "Tailscale",
} satisfies Record<Reach, string>;

/** Every address is where it listens. What a firewall or a provider's network lets through is not in any report. */
export const FIREWALL_NOTE =
  "A firewall may still stop what listens on every address. The hub does not see firewalls.";

type Port = Host["ports"][number];

const EVERY = new Set(["*", "::", [0, 0, 0, 0].join(".")]);
const LOOPBACK = new Set(["::1", "localhost"]);
const TAILSCALE_INTERFACE = /^tailscale\d+$/u;
const DOCKER_INTERFACE = /^(?:docker\d+|br-[\da-f]{12})$/u;
const TAILNET_V6 = "fd7a:115c:a1e0:";
const MAPPED = "::ffff:";

const V4 = /^(?<first>\d{1,3})\.(?<second>\d{1,3})\.\d{1,3}\.\d{1,3}$/u;

const ofV4 = (address: string) => {
  const parts = V4.exec(address)?.groups;
  const first = Number(parts?.first);
  const second = Number(parts?.second);

  if (first === 127 || address === [172, 17, 0, 1].join(".")) {
    return "machine" satisfies Reach;
  }

  return first === 100 && second >= 64 && second < 128
    ? ("tailnet" satisfies Reach)
    : ("some" satisfies Reach);
};

const parted = (address: string) => {
  const [bare = "", zone = ""] = address.split("%");

  return {
    plain: bare.startsWith(MAPPED) ? bare.slice(MAPPED.length) : bare,
    zone,
  };
};

/** The one interface a socket listens on at every address it has, or null for any other socket. */
export const interfaceIn = (address: string) => {
  const { plain, zone } = parted(address);

  return EVERY.has(plain) && zone !== "" ? zone : null;
};

/**
 * From where a socket at `address` can be reached, as `ss` writes it: with the interface after a
 * `%`, which is then the only way in, and an IPv4 address inside an IPv6 one. Docker's own bridge is there for the containers of
 * the one machine. `tailnet` is the machine's own address on Tailscale.
 */
export const reachOf = (
  { address }: Pick<Port, "address">,
  tailnet: string | null
) => {
  const { plain, zone } = parted(address);

  if (LOOPBACK.has(plain) || zone === "lo" || DOCKER_INTERFACE.test(zone)) {
    return "machine" satisfies Reach;
  }

  if (TAILSCALE_INTERFACE.test(zone)) {
    return "tailnet" satisfies Reach;
  }

  if (EVERY.has(plain)) {
    return (zone === "" ? "every" : "some") satisfies Reach;
  }

  return plain === tailnet || plain.toLowerCase().startsWith(TAILNET_V6)
    ? ("tailnet" satisfies Reach)
    : ofV4(plain);
};

/** One port something listens on, from where it can be reached, and at which addresses. */
export interface Socket {
  readonly addresses: readonly string[];
  readonly port: number;
  readonly protocol: string;
  readonly reach: Reach;
}

/** Something that listens on a machine, by the service or the process that holds its ports. */
export interface Listener {
  readonly name: string;
  /** The widest reach of its ports. */
  readonly reach: Reach;
  /** By port, then by protocol. */
  readonly sockets: readonly Socket[];
  /** The system service it is, or null for a process in none. */
  readonly unit: string | null;
}

const collator = new Intl.Collator("en", { numeric: true });

/** The widest of `reaches`. */
export const widest = (reaches: readonly Reach[]) =>
  REACHES.find((reach) => reaches.includes(reach)) ?? "machine";

const portKey = ({ port, protocol }: Pick<Port, "port" | "protocol">) =>
  `${protocol}/${port}`;

/**
 * Which one service says it holds each port, as a line of text, so that a report in which only the
 * use of a service moved says the same as the one before.
 */
export const unitsIn = (services: Host["services"]) =>
  services
    .flatMap(({ ports = [], unit }) =>
      [...new Set(ports.map(portKey))].map((key) => `${key} ${unit}`)
    )
    .join("\n");

const unitsByPort = (said: string) => {
  const units = new Map<string, string | null>();

  for (const line of said.split("\n")) {
    const at = line.indexOf(" ");
    const key = line.slice(0, at);

    units.set(key, units.has(key) ? null : line.slice(at + 1));
  }

  return units;
};

const socketOf = (
  { port, protocol }: Port,
  ports: readonly Port[],
  tailnet: string | null
) =>
  ({
    addresses: [...new Set(ports.map(({ address }) => address))].toSorted(
      collator.compare
    ),
    reach: widest(ports.map((each) => reachOf(each, tailnet))),
    port,
    protocol,
  }) satisfies Socket;

/**
 * Everything that listens on a machine, by name. A port belongs to the one service that says it
 * holds it. Where two do, or none does, it goes by the process that holds it, and where that is not
 * known either by the port itself. So a port is on the list once, and never under a guess.
 */
export const listenersOn = (
  open: Host["ports"],
  unitsSaid: string,
  tailnet: string | null
) => {
  const units = unitsByPort(unitsSaid);
  const held = new Map<string, { ports: Port[]; unit: string | null }>();

  const processesAt = new Map<string, Set<string | null>>();

  for (const port of open) {
    const at = processesAt.get(portKey(port)) ?? new Set();

    at.add(port.process);
    processesAt.set(portKey(port), at);
  }

  for (const port of open) {
    const key = portKey(port);

    const unit =
      processesAt.get(key)?.size === 1 ? (units.get(key) ?? null) : null;

    const name =
      unit?.replace(/\.service$/u, "") ?? port.process ?? `:${port.port}`;

    const of = `${unit ?? ""} ${name}`;
    const listener = held.get(of) ?? { ports: [], unit };

    listener.ports.push(port);
    held.set(of, listener);
  }

  return [...held]
    .map(([of, { ports, unit }]) => {
      const sockets = [...Map.groupBy(ports, portKey).values()]
        .flatMap((each) => {
          const [first] = each;

          return first === undefined ? [] : [socketOf(first, each, tailnet)];
        })
        .toSorted(
          (a, b) => a.port - b.port || a.protocol.localeCompare(b.protocol)
        );

      return {
        name: of.slice(of.indexOf(" ") + 1),
        reach: widest(sockets.map(({ reach }) => reach)),
        sockets,
        unit,
      } satisfies Listener;
    })
    .toSorted(
      (a, b) =>
        collator.compare(a.name, b.name) ||
        Number(a.unit === null) - Number(b.unit === null)
    );
};
