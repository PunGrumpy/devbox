import type { Database, Host, Machine } from "@/lib/machines";
import type { Talk } from "@/lib/talks";
import type { Fleet } from "@/lib/topology";

import { databaseMachine } from "./databases";
import { machine } from "./machine";

type Port = Host["ports"][number];

const DISK = 500_000_000_000;

/** A port that `process` holds, on every address unless told another. */
export const socket = (process: string, port: number, address = "*") =>
  ({ address, port, process, protocol: "tcp" }) satisfies Port;

/** A systemd unit that says it holds `ports`. */
export const service = (
  unit: string,
  ports: readonly number[],
  state: "failed" | "running" = "running"
) =>
  ({
    active: state === "failed" ? "failed" : "active",
    description: "",
    ports: ports.map((port) => ({ port, protocol: "tcp" })),
    restarts: 0,
    since: null,
    sub: state,
    unit,
  }) satisfies Host["services"][number];

/** Where a machine stands on Tailscale while it is online. */
export const onTailnet = (name: string) => ({
  dns: `${name}.tailnet.example`,
  ip: `tailscale-${name}`,
  lastSeen: null,
  online: true,
  os: "linux",
});

interface ServerOver {
  readonly databases?: readonly Database[];
  readonly ports?: readonly Port[];
  readonly services?: Host["services"];
  /** How full its disk is, in percent. */
  readonly used?: number;
}

/** A machine that reports, on Tailscale, with what listens on it. */
export const server = (
  name: string,
  { databases = [], ports = [], services = [], used = 60 }: ServerOver = {}
) => {
  const { host } = databaseMachine(name, [...databases]);

  if (host === undefined) {
    throw new Error("a machine with databases reports");
  }

  return machine(name, {
    host: {
      ...host,
      disks: [
        {
          device: "/dev/vda1",
          fs: "ext4",
          mount: "/",
          total: DISK,
          used: (DISK * used) / 100,
        },
      ],
      ports: [...ports],
      services: [...services],
    },
    tailscale: onTailnet(name),
  }) satisfies Machine;
};

export const T3 = service("t3code@demo.service", [3773]);
export const SSH = service("ssh.service", [22]);
export const TAILSCALED = service("tailscaled.service", [41_641]);

/** Two servers with no projects, and the laptop of who runs them. */
export const YOURS = {
  machines: [
    server("box-1", {
      ports: [
        socket("node", 3773),
        socket("sshd", 22),
        socket("Xvnc", 5999),
        socket("tailscaled", 41_641),
        socket("containerd", 44_479, "127.0.0.1"),
      ],
      services: [SSH, T3, TAILSCALED, service("containerd.service", [44_479])],
    }),
    server("cloud-2", {
      ports: [socket("sshd", 22), socket("tailscaled", 41_641)],
      services: [SSH, TAILSCALED],
      used: 91,
    }),
    machine("laptop", {
      kind: "mac",
      spoke: null,
      t3: null,
      tailscale: onTailnet("laptop"),
    }),
  ],
  projects: [],
} satisfies Fleet;

/** The laptop, connected to SSH on box-1. */
export const LAPTOP_TO_SSH = {
  agoMs: 0,
  from: { holders: [], kind: "machine", machine: "laptop" },
  id: "laptop to ssh",
  open: 1,
  port: 22,
  to: {
    holders: [{ kind: "service", name: "ssh.service" }],
    kind: "machine",
    machine: "box-1",
  },
} satisfies Talk;
