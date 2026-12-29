import type { Host, Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { Talk } from "@/lib/talks";
import type { Fleet } from "@/lib/topology";

import type { Random } from "../../../../packages/cli/test/search/search";
import { database } from "./databases";
import { machine } from "./machine";
import { project, release } from "./projects";

const WORDS = [
  "api",
  "shop",
  "postgres-replica",
  "m",
  "Observability",
  "WWWWWWWWWWWW",
  "node-exporter",
  "queue",
  "2026",
] as const;

const THAI = [
  "เซิร์ฟเวอร์สำหรับทดสอบระบบสั่งซื้อสินค้า",
  "ฐานข้อมูลลูกค้า",
  "ระบบหลังบ้าน",
] as const;

const LONGEST = 60;

const nameIn = (random: Random, at: number) => {
  if (random.chance(0.12)) {
    return `${random.pick(THAI)}${at}`;
  }

  if (random.chance(0.12)) {
    return `${"x".repeat(LONGEST - String(at).length)}${at}`;
  }

  const words = Array.from({ length: 1 + random.int(5) }, () =>
    random.pick(WORDS)
  );

  return `${words.join(random.pick(["-", " ", ""]))}${at}`.slice(-LONGEST);
};

const ADDRESSES = [
  "*",
  "*",
  "127.0.0.1",
  "127.0.0.1",
  [100, 101, 102, 103].join("."),
  "192.0.2.7",
] as const;

const PLACES = ["r2", "s3", "other", null] as const;

const many = <Made>(count: number, make: (at: number) => Made) =>
  Array.from({ length: count }, (_, at) => make(at));

const servicesIn = (random: Random, count: number) => {
  const made = many(count, (at) => {
    const unit = `${nameIn(random, at).replaceAll(" ", "-")}.service`;

    const ports = many(random.chance(0.85) ? 1 + random.int(3) : 0, (each) => ({
      address: random.pick(ADDRESSES),
      port: 1000 + at * 10 + each,
      process: unit.slice(0, 15),
      protocol: random.chance(0.9) ? "tcp" : "udp",
    }));

    return { isFailed: random.chance(0.1), ports, unit };
  });

  const web = random.chance(0.5)
    ? [80, 443].map((port) => ({
        port,
        address: "*",
        process: "caddy",
        protocol: "tcp",
      }))
    : [];

  return {
    ports: [...made.flatMap(({ ports }) => ports), ...web],
    services: made.map(({ isFailed, ports, unit }) => ({
      unit,
      active: isFailed ? "failed" : "active",
      description: "",
      ports: ports.map(({ port, protocol }) => ({ port, protocol })),
      restarts: 0,
      since: null,
      sub: isFailed ? "failed" : "running",
    })),
  } satisfies Pick<Host, "ports" | "services">;
};

const tailnetOf = (name: string, isOnline: boolean, os: string) => ({
  dns: `${name}.tailnet.example`,
  ip: `tailscale-${name}`,
  lastSeen: null,
  online: isOnline,
  os,
});

const serverIn = (random: Random, name: string, things: number) => {
  const isOnline = random.chance(0.85);
  const databases = random.int(Math.min(12, things + 1));
  const place = random.pick(PLACES);

  return machine(name, {
    backupSetup: {
      place,
      off: false,
      running: false,
      snapshots: [],
      takes: [],
      timer: "on",
      why: null,
    },
    host: random.chance(0.9)
      ? {
          ...servicesIn(random, things - databases),
          databases: many(databases, (at) =>
            database(`${nameIn(random, at)}-db`, {
              projects: many(random.int(4), () => ({
                connected: random.chance(0.85),
                env: "DATABASE_URL",
                project: `app-${random.int(8)}`,
              })),
              running: random.chance(0.9),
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
    state: isOnline ? "online" : "offline",
    tailscale: random.chance(0.85) ? tailnetOf(name, isOnline, "linux") : null,
  }) satisfies Machine;
};

const projectsOn = (random: Random, { name, state }: Machine) =>
  many(random.chance(0.6) ? random.int(9) : 0, (at) =>
    project(`app-${at}`, {
      deployment: {
        kept: null,
        live: random.chance(0.8) ? "1" : null,
        next: null,
      },
      domains: many(random.int(3), (each) => ({
        certificate: "valid" as const,
        name: `${nameIn(random, at).replaceAll(" ", "-")}-${name}-${each}.example.com`,
      })),
      machine: name,
      online: state === "online",
      releases: [release("1")],
      running: random.chance(0.85),
    })
  ) satisfies Project[];

const endOf = (random: Random, { host, name }: Machine) => {
  const services = host?.services ?? [];
  const at = services[random.int(services.length + 1)];

  return {
    holders:
      at === undefined ? [] : [{ kind: "service" as const, name: at.unit }],
    kind: "machine" as const,
    machine: name,
  };
};

const talksIn = (random: Random, machines: readonly Machine[]) => {
  const [first, ...rest] = machines;

  if (first === undefined) {
    return [];
  }

  return many(random.int(machines.length * 2), (at) => ({
    agoMs: 0,
    from: endOf(random, random.pick([first, ...rest])),
    id: `talk ${at}`,
    open: 1,
    port: 22,
    to: endOf(random, random.pick([first, ...rest])),
  })) satisfies Talk[];
};

/** How large a made-up fleet is. */
export interface Size {
  readonly devices: number;
  readonly servers: number;
  /** The most things on one machine, besides its projects. */
  readonly things: number;
}

/** The sizes that stand for any fleet: few machines with much on them, and many with little. */
export const sizeIn = (random: Random) => {
  const servers = random.pick([0, 1, 1, 2, 2, 3, 4, 5, 9, 16, 40]);

  return {
    servers,
    devices: random.pick([0, 1, 2, 3, 9]),
    things: random.pick(servers > 4 ? [0, 3, 12] : [0, 1, 6, 15, 60]),
  } satisfies Size;
};

/** A made-up fleet of the names and numbers that break a map, and who on it talked to whom. */
export const wideFleetIn = (random: Random, size = sizeIn(random)) => {
  const servers = many(size.servers, (at) =>
    serverIn(random, nameIn(random, at), random.int(size.things + 1))
  );

  const devices = many(size.devices, (at) => {
    const name = `${nameIn(random, at)}-of-mine`;

    return machine(name, {
      kind: "mac",
      spoke: null,
      state: random.chance(0.6) ? "online" : "offline",
      tailscale: tailnetOf(name, true, "macOS"),
    });
  });

  const machines = [...servers, ...devices];

  return {
    fleet: {
      machines,
      projects: servers.flatMap((each) => projectsOn(random, each)),
      tunnels: servers
        .filter(() => random.chance(0.15))
        .map(({ name }) => ({
          name,
          url: `https://${name.replaceAll(" ", "-")}.example.net`,
        })),
    } satisfies Fleet,
    talks: talksIn(random, machines),
  };
};
