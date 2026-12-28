import type { Host, Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { Fleet } from "@/lib/topology";

import type { Random } from "../../../../packages/cli/test/search/search";
import { database } from "./databases";
import { machine } from "./live-page";
import { project, release } from "./projects";

type Port = Host["ports"][number];

const ADDRESSES = [
  "*",
  "::",
  "127.0.0.1",
  "::1",
  [100, 101, 102, 103].join("."),
  [172, 17, 0, 1].join("."),
  "192.0.2.7",
  "127.0.0.53%lo",
] as const;

const UNITS = ["caddy.service", "sshd.service", "ollama.service"] as const;
const PROCESSES = ["caddy", "sshd", "tmux: server", null] as const;
const CERTIFICATES = ["valid", "waiting", "off"] as const;

const some = <Made>(random: Random, most: number, make: (at: number) => Made) =>
  Array.from({ length: random.int(most + 1) }, (_, at) => make(at));

const portIn = (random: Random) =>
  ({
    address: random.pick(ADDRESSES),
    port: random.pick([22, 80, 443, 8080]),
    process: random.pick(PROCESSES),
    protocol: random.chance(0.8) ? "tcp" : "udp",
  }) satisfies Port;

/** What a made-up machine listens on, with ports that two services claim and that none does. */
export const listeningIn = (random: Random) => {
  const ports = some(random, 8, () => portIn(random));

  return {
    ports,
    services: UNITS.map((unit) => ({
      active: "active",
      description: "",
      ports: ports
        .filter(() => random.chance(0.3))
        .map(({ port, protocol }) => ({ port, protocol })),
      restarts: 0,
      since: null,
      sub: "running",
      unit,
    })),
  } satisfies Pick<Host, "ports" | "services">;
};

const machineIn = (random: Random, name: string) => {
  const online = random.chance(0.8);

  return machine(name, {
    host: random.chance(0.8)
      ? {
          ...listeningIn(random),
          databases: some(random, 4, (at) =>
            database(`db-${at}`, {
              projects: some(random, 3, () => ({
                connected: random.chance(0.7),
                project: `app-${random.int(5)}`,
                env: "DATABASE_URL",
              })),
              running: random.chance(0.8),
            })
          ),
          disks: [],
          ops: [],
          processes: [],
          receivedAt: "2026-12-02T10:00:00Z",
          root: true,
          swap: null,
          updates: null,
        }
      : undefined,
    state: online ? "online" : "offline",
    tunnel: null,
  }) satisfies Machine;
};

const projectsOn = (random: Random, { name, state }: Machine) =>
  some(random, 4, (at) =>
    project(`app-${at}`, {
      deployment: {
        kept: null,
        live: random.chance(0.8) ? "1" : null,
        next: null,
      },
      domains: some(random, 3, () => ({
        certificate: random.pick(CERTIFICATES),
        name: `site-${random.int(6)}.example.com`,
      })),
      machine: name,
      online: state === "online",
      releases: [release("1")],
      running: random.chance(0.8),
    })
  ) satisfies Project[];

/** A made-up fleet, in which names repeat from one machine to the next and databases are shared. */
export const fleetIn = (random: Random) => {
  const machines = some(random, 6, (at) => machineIn(random, `box-${at}`));

  return {
    machines,
    projects: machines.flatMap((each) => projectsOn(random, each)),
    tunnels: machines
      .filter(() => random.chance(0.2))
      .map(({ name }) => ({ name, url: `https://${name}.example.net` })),
  } satisfies Fleet;
};

/** `items` in another order. */
export const shuffled = <Item>(random: Random, items: readonly Item[]) =>
  items
    .map((item) => ({ at: random.int(1_000_000), item }))
    .toSorted((a, b) => a.at - b.at)
    .map(({ item }) => item);
