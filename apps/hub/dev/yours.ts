import type { FakeMachine } from "./fake-hub";
import { agentsElsewhere, agentsInEveryApp } from "./other-agents";
import {
  namedAccounts,
  otherAccounts,
  otherThreads,
  threadsInReview,
} from "./t3-work";
import { threeUsers, twoUsers } from "./users";

type Host = NonNullable<FakeMachine["host"]>;

interface Listens {
  readonly at?: string;
  readonly port: number;
  readonly process: string;
  readonly protocol?: "tcp" | "udp";
  readonly unit?: string;
}

const HERE = "localhost";

const EVERYWHERE = [
  { port: 22, process: "sshd", unit: "ssh.service" },
  { port: 3773, process: "node", unit: "t3code.service" },
  {
    port: 41_641,
    process: "tailscaled",
    protocol: "udp",
    unit: "tailscaled.service",
  },
] as const satisfies readonly Listens[];

const LISTENS = {
  "box-1": [
    ...EVERYWHERE,
    { port: 5999, process: "Xvnc" },
    {
      at: HERE,
      port: 44_479,
      process: "containerd",
      unit: "containerd.service",
    },
    { at: HERE, port: 37_955, process: "cloudflared" },
    { at: HERE, port: 18_080, process: "ssh" },
  ],
  "cloud-2": [
    ...EVERYWHERE,
    { port: 80, process: "caddy", unit: "caddy.service" },
    { port: 443, process: "caddy", unit: "caddy.service" },
    {
      at: HERE,
      port: 44_480,
      process: "containerd",
      unit: "containerd.service",
    },
  ],
} as const satisfies Record<string, readonly Listens[]>;

type Server = keyof typeof LISTENS;

const hostOf = (host: Host, name: Server, rootUsed: number) => {
  const listens: readonly Listens[] = LISTENS[name];
  const units = new Set(listens.map(({ unit }) => unit));

  return {
    ...host,
    disks: (host.disks ?? []).flatMap((disk) =>
      disk.mount === "/" ? [{ ...disk, used: rootUsed * 1e9 }] : []
    ),
    ports: listens.map(({ at = "*", port, process, protocol = "tcp" }) => ({
      address: at,
      port,
      process,
      protocol,
    })),
    services: (host.services ?? []).flatMap((service) =>
      service.active === "active" &&
      (units.has(service.unit) || service.unit === "devboxd.service")
        ? [
            {
              ...service,
              ports: listens.flatMap(({ port, protocol = "tcp", unit }) =>
                unit === service.unit ? [{ port, protocol }] : []
              ),
            },
          ]
        : []
    ),
    updates:
      host.updates === null || host.updates === undefined
        ? host.updates
        : { ...host.updates, pending: 0, rebootRequired: false, security: 0 },
  } satisfies Host;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const onTailnet = (name: string, os: string, isOnline = true) => ({
  ip: `tailscale-ip-${name}`,
  dns: `${name}.tail1234.ts.net`,
  lastSeen: isOnline ? null : new Date(Date.now() - 2 * DAY_MS).toISOString(),
  online: isOnline,
  os,
});

const server = (
  from: FakeMachine,
  name: Server,
  {
    cpu,
    memory,
    os = from.host?.os,
    rootUsed,
  }: { cpu: number; memory: number; os?: Host["os"]; rootUsed: number }
) =>
  ({
    ...from,
    backup: null,
    here: name === "box-1",
    host:
      from.host === null || from.host === undefined
        ? from.host
        : hostOf({ ...from.host, os }, name, rootUsed),
    rex: null,
    runs: [],
    t3:
      from.t3 === null
        ? null
        : { ...from.t3, label: name, url: `https://${name}.tail1234.ts.net` },
    tailscale: onTailnet(name, "linux"),
    units: [],
    vitals:
      from.vitals === null
        ? null
        : {
            ...from.vitals,
            disk: { ...from.vitals.disk, used: rootUsed * 1e9 },
            memory: { total: 32e9, used: memory * 0.32e9 },
            cpu,
          },
    name,
  }) satisfies FakeMachine;

const device = (name: string, kind: "mac" | "windows", isOnline: boolean) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    rex: null,
    runs: null,
    spoke: null,
    state: isOnline ? "online" : "offline",
    t3: null,
    tailscale: onTailnet(name, kind === "mac" ? "macOS" : "windows", isOnline),
    tunnel: null,
    units: null,
    vitals: null,
    kind,
    name,
  }) satisfies FakeMachine;

/** What the demo calls the machine that stands behind each server of `yours`. */
export const YOURS = new Map([
  ["edge-7", "box-1"],
  ["node-10", "cloud-2"],
]);

/**
 * Two Linux servers with devboxd and no project, one with t3os and a Board and one with a disk almost full,
 * and a laptop and a desktop that only Tailscale knows. Both have T3 Code, with accounts, threads
 * and users of their own. The servers are made from the demo's machine `from`.
 */
export const yoursFrom = ({
  doctor: _doctor,
  t3Work,
  ...from
}: FakeMachine) => [
  {
    ...server(from, "box-1", { cpu: 12, memory: 41, rootUsed: 315 }),
    accounts: namedAccounts(Date.now()),
    otherAgents: agentsInEveryApp(Date.now()),
    chosen:
      from.chosen === null
        ? null
        : {
            ...from.chosen,
            apps: [...from.chosen.apps, "board" as const],
          },
    t3Work:
      t3Work === undefined
        ? t3Work
        : {
            ...t3Work,
            counts: { ...t3Work.counts, idle: 12 },
            threads: [...t3Work.threads, ...threadsInReview(Date.now())],
          },
    users: threeUsers(Date.now()),
  },
  {
    ...server(from, "cloud-2", {
      cpu: 4,
      memory: 58,
      os: { id: "ubuntu", name: "Ubuntu", version: "26.04" },
      rootUsed: 455,
    }),
    accounts: otherAccounts(Date.now()),
    otherAgents: agentsElsewhere(Date.now()),
    t3Work: otherThreads(Date.now()),
    users: twoUsers(Date.now()),
  },
  device("laptop", "mac", true),
  device("desktop", "windows", false),
];
