import { z } from "zod";

import { snapshotSchema } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { requestLists, withFolders } from "@/lib/setups-lists";

import { accessRoute, askRoute, standingIn } from "./access";
import { agentTokensRoute } from "./agent-tokens";
import { connectionsOf } from "./connections";
import { applyOp, copyOp, toolsOf, withCopies } from "./copies";
import {
  DATABASE_OPS,
  databaseOp,
  databasesIn,
  databasesOf,
  isConnected,
} from "./databases";
import { datasetOf, demoNameOf, snapshotIn, userOf } from "./datasets";
import type { Dataset } from "./datasets";
import { dotfilesRoute, takeDotfiles, withDotfiles } from "./dotfiles";
import { invitesRoute, linkRoute } from "./invites";
import { demoBackupsOf, memoryOp, withMemoryBackups } from "./memory-backups";
import { arrivingHost, enrolls, getsDocker } from "./new-machine";
import { noticePlacesRoute } from "./notice-places";
import { agentsBesideRex, NO_AGENTS } from "./other-agents";
import type { FakeAgents } from "./other-agents";
import { notAllowed, peopleRoute, roleIn } from "./people";
import { PROJECT_OPS, projectOp, projectsIn, troublesIn } from "./projects";
import { recordRoute } from "./record";
import { refuse } from "./refuse";
import { repoReply } from "./repo";
import { setupFleet } from "./setup-fleets";
import { withFolderOf } from "./setup-folders";
import type { CopyLists } from "./setup-waits";
import { leaveSetups, setupsRoute } from "./setups";
import { signInOp, withNumbers, withSignIns } from "./sign-ins";
import {
  BUILD_SKILLS,
  EDGE_SKILLS,
  asideOp,
  linkOp,
  skillsReply,
  summaryOf,
} from "./skills-lists";
import { cleanOp, withStorage } from "./storage";
import {
  manyAccounts,
  oneAccount,
  quietThreads,
  threadsAtWork,
  UNKNOWN_DATABASE,
} from "./t3-work";
import type { FakeWork } from "./t3-work";
import { threeUsers } from "./users";

const MACHINE_NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;

const enrollSchema = z.object({ name: z.string().regex(MACHINE_NAME) });

const connectSchema = z.object({
  account: z.string().optional(),
  token: z.string().min(1),
  zone: z.string().optional(),
});

const PORT = Number(process.env.FAKE_HUB_PORT ?? "3780");
const SLOW_MS = 700;
const LINE_MS = 600;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HISTORY = 1440;
const BOX_SILENT_MS = 5 * 60 * MINUTE;

const HTTP_ACCEPTED = 202;
const HTTP_CREATED = 201;
const JOIN_MS = 8 * SECOND;
const CODE_MS = 10 * MINUTE;
const HTTP_NOT_FOUND = 404;
const HTTP_UNAUTHORIZED = 401;
const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;
const HTTP_NO_CONTENT = 204;
const HTTP_FORBIDDEN = 403;
const HTTP_FOUND = 302;
const HTTP_SERVICE_UNAVAILABLE = 503;
const HTTP_METHOD_NOT_ALLOWED = 405;

const SET_UP = process.env.FAKE_HUB_NOT_SET_UP !== "1";

let signedIn = SET_UP && process.env.FAKE_HUB_SIGNED_OUT !== "1";

const USER = {
  id: "4242",
  image: null,
  login: "made-up-user",
  name: "Made Up",
};

const SETTINGS = {
  address: "https://hub.example.com",
  notices: { host: "ntfy.example.com", programs: true, signed: false },
  problems: {
    notices: [],
    tokens: [
      "HUB_DEPLOY_TOKEN no longer opens anything. Make each agent a token of its own, then take it out of the hub's settings",
    ],
  },
  runsOn: "cloudflare",
};

let cloudflare: { kind: "token"; zone: string } | null = null;

const ACCOUNTS = [
  { id: "account-1", name: "Example Studio" },
  { id: "account-2", name: "Example Lab" },
];

const ZONES = [
  { id: "zone-1", name: "example.com" },
  { id: "zone-2", name: "example.org" },
];

interface FakeRun {
  code?: number;
  endedAt: string | null;
  failed?: true;
  id: string;
  lines: readonly string[];
  startedAt: number;
  what: string;
}

const iso = (at: number) => new Date(at).toISOString();

const started = Math.floor(performance.timeOrigin);

const RUN_LINES = [
  "Reading what the hub asked for",
  "Checking T3 Code",
  "Installing Claude Code",
  "Installing Node.js",
  "Linking the shell files",
  "Restarting t3code.service",
  "Done",
];

const TOOLS = ["node", "python", "uv", "go", "rust", "deno", "pnpm", "zig"];

const LONG_LINES = [
  "Reading what the hub asked for",
  ...TOOLS.flatMap((tool) => [
    `==> ${tool}: checking the version in mise`,
    `mise ${tool}@latest  download`,
    `mise ${tool}@latest  extract`,
    `mise ${tool}@latest  install`,
    `warning: ${tool} was already on PATH, keeping devbox's copy first`,
    `${tool} is installed`,
  ]),
  "Linking the shell files",
  "Done",
];

const FAILED_LINES = [
  "Reading what the hub asked for",
  "Installing Rust",
  "mise rust@latest  download",
  "error: could not reach static.rust-lang.org: connection timed out",
  "Rust was not installed, so nothing changed",
];

const runs = new Map<string, FakeRun[]>([
  [
    "edge-7",
    [
      {
        endedAt: iso(started - 3 * 60 * MINUTE + 51 * SECOND),
        id: "20261205T050000000Z-bbb",
        lines: LONG_LINES,
        startedAt: started - 3 * 60 * MINUTE,
        what: "apply",
      },
    ],
  ],
  [
    "build-2",
    [
      {
        endedAt: iso(started - 40 * MINUTE),
        id: "20261205T080000000Z-aaa",
        lines: RUN_LINES,
        startedAt: started - 42 * MINUTE,
        what: "apply",
      },
      {
        endedAt: iso(started - 26 * 60 * MINUTE + 38 * SECOND),
        failed: true,
        id: "20261204T060000000Z-ccc",
        lines: FAILED_LINES,
        startedAt: started - 26 * 60 * MINUTE,
        what: "apply",
      },
    ],
  ],
]);

const tailscale = (ip: string, online = true) => ({
  dns: `${ip.replace("tailscale-ip-", "host-")}.tail1234.ts.net`,
  lastSeen: online ? null : iso(started - 3 * 60 * MINUTE),
  os: "linux",
  ip,
  online,
});

const t3 = (label: string, version: string, latencyMs: number | null) => ({
  environmentId: `env-${label}`,
  link: null,
  url: `https://${label}.tail1234.ts.net`,
  label,
  latencyMs,
  version,
});

const DAEMON = { commit: "ac202d2", version: "0.1.0" };

const unit = (name: string, active = "active", restarts = 0) => ({
  active,
  restarts,
  unit: name,
});

const vitals = (
  load: number,
  memory: number,
  disk: number,
  cpu: number | null = null,
  network: { received: number; sent: number } | null = null
) => ({
  disk: { total: 500e9, used: disk * 1e9 },
  memory: { total: 32e9, used: memory * 1e9 },
  cpu,
  load,
  network,
});

const PROCESS_NAMES = [
  "node",
  "bun",
  "claude",
  "codex",
  "postgres",
  "sshd",
  "systemd-journald",
  "tailscaled",
  "containerd",
  "dockerd",
  "caddy",
  "redis-server",
  "nginx",
  "prometheus",
  "node_exporter",
  "grafana",
  "systemd",
  "systemd-logind",
  "systemd-resolved",
  "systemd-networkd",
  "cron",
  "rsyslogd",
  "dbus-daemon",
  "polkitd",
  "unattended-upgr",
  "snapd",
  "multipathd",
  "agetty",
  "chronyd",
  "fail2ban-server",
  "zsh",
  "tmux: server",
  "git",
  "rg",
  "esbuild",
  "tsserver",
  "next-server",
  "turbo",
  "python3",
  "uvicorn",
  "minio",
  "restic",
  "containerd-shim",
  "docker-proxy",
  "postgres: walwriter",
  "postgres: checkpointer",
  "postgres: autovacuum",
  "kworker/0:1",
  "ksoftirqd/0",
  "rcu_sched",
];

const service = (
  name: string,
  description: string,
  active = "active",
  restarts = 0
) => ({
  active,
  description,
  restarts,
  since:
    active === "inactive"
      ? null
      : iso(started - (restarts + 1) * 37 * 60 * MINUTE),
  sub:
    {
      active: "running",
      activating: "auto-restart",
      failed: "failed",
      inactive: "dead",
    }[active] ?? active,
  unit: name,
});

const SERVICES = [
  service("ssh.service", "OpenBSD Secure Shell server"),
  service("postgresql@16-main.service", "PostgreSQL Cluster 16-main"),
  service("tailscaled.service", "Tailscale node agent"),
  service("docker.service", "Docker Application Container Engine"),
  service("containerd.service", "containerd container runtime"),
  service("backup.service", "Nightly restic backup", "failed", 3),
  service(
    "nginx.service",
    "A high performance web server and a reverse proxy server",
    "failed",
    5
  ),
  service("cron.service", "Regular background program processing daemon"),
  service("caddy.service", "Caddy web server"),
  service("redis-server.service", "Advanced key-value store"),
  service("prometheus.service", "Monitoring system and time series database"),
  service(
    "prometheus-node-exporter.service",
    "Prometheus exporter for machine metrics"
  ),
  service("grafana-server.service", "Grafana instance"),
  service("minio.service", "MinIO object storage", "activating", 7),
  service("t3code.service", "T3 Code"),
  service("ollama.service", "Ollama Service"),
  service("devboxd.service", "devboxd, what this machine tells its hub"),
  service("devbox-spoke.service", "devbox spoke"),
  service("user@1000.service", "User Manager for UID 1000"),
  service(
    "user-runtime-dir@1000.service",
    "User Runtime Directory /run/user/1000"
  ),
  service("systemd-journald.service", "Journal Service"),
  service("systemd-logind.service", "User Login Management"),
  service("systemd-resolved.service", "Network Name Resolution"),
  service("systemd-networkd.service", "Network Configuration"),
  service(
    "systemd-timesyncd.service",
    "Network Time Synchronization",
    "inactive"
  ),
  service(
    "systemd-udevd.service",
    "Rule-based Manager for Device Events and Files"
  ),
  service("dbus.service", "D-Bus System Message Bus"),
  service("polkit.service", "Authorization Manager"),
  service("rsyslog.service", "System Logging Service"),
  service("unattended-upgrades.service", "Unattended Upgrades Shutdown"),
  service("snapd.service", "Snap Daemon"),
  service("multipathd.service", "Device-Mapper Multipath Device Controller"),
  service("getty@tty1.service", "Getty on tty1"),
  service("serial-getty@ttyS0.service", "Serial Getty on ttyS0"),
  service("chrony.service", "chrony, an NTP client/server"),
  service("fail2ban.service", "Fail2Ban Service"),
  service("ufw.service", "Uncomplicated firewall"),
  service("apparmor.service", "Load AppArmor profiles"),
  service("cups.service", "CUPS Scheduler", "inactive"),
  service("ModemManager.service", "Modem Manager", "inactive"),
  service("cloud-init.service", "Cloud-init: Network Stage", "inactive"),
  service("certbot-renew.service", "Certbot renewal", "failed", 1),
  service("logrotate.service", "Rotate log files", "inactive"),
  service("man-db.service", "Daily man-db regeneration", "inactive"),
  service(
    String.raw`systemd-fsck@dev-disk-by\x2duuid-6f3c2b6e\x2d8f1a\x2d4c55\x2d9d2e\x2d1b3c4d5e6f70.service`,
    "File System Check on /dev/disk/by-uuid/6f3c2b6e-8f1a-4c55-9d2e-1b3c4d5e6f70"
  ),
  service(
    "actions.runner.acme-widgets.edge-7-runner-01.service",
    "GitHub Actions Runner (acme-widgets.edge-7-runner-01)"
  ),
  {
    ...service("rc-local.service", "/etc/rc.local Compatibility"),
    sub: "exited",
  },
];

const ONESHOTS = new Set([
  "backup.service",
  "certbot-renew.service",
  "logrotate.service",
  "man-db.service",
]);

const MIB = 1024 ** 2;

interface Usage {
  readonly cpu: number;
  readonly memory: number;
  readonly ports?: readonly (readonly [number, string])[];
}

const USAGE = new Map<string, Usage>(
  Object.entries({
    "caddy.service": {
      cpu: 2.6,
      memory: 38 * MIB,
      ports: [
        [80, "tcp"],
        [443, "tcp"],
        [443, "udp"],
        [2019, "tcp"],
      ],
    },
    "chrony.service": { cpu: 0, memory: 3 * MIB, ports: [[123, "udp"]] },
    "containerd.service": { cpu: 0.6, memory: 54 * MIB },
    "cron.service": { cpu: 0, memory: 2 * MIB },
    "devbox-spoke.service": {
      cpu: 0.2,
      memory: 41 * MIB,
      ports: [[3780, "tcp"]],
    },
    "devboxd.service": { cpu: 0.3, memory: 24 * MIB },
    "docker.service": { cpu: 1.2, memory: 96 * MIB, ports: [[8080, "tcp"]] },
    "fail2ban.service": { cpu: 0.3, memory: 42 * MIB },
    "grafana-server.service": {
      cpu: 1.9,
      memory: 182 * MIB,
      ports: [[3000, "tcp"]],
    },
    "ollama.service": {
      cpu: 240,
      memory: 5.4 * 1024 * MIB,
      ports: [[11_434, "tcp"]],
    },
    "postgresql@16-main.service": {
      cpu: 3.4,
      memory: 412 * MIB,
      ports: [[5432, "tcp"]],
    },
    "prometheus-node-exporter.service": {
      cpu: 0.4,
      memory: 18 * MIB,
      ports: [[9100, "tcp"]],
    },
    "prometheus.service": {
      cpu: 4.8,
      memory: 620 * MIB,
      ports: [[9090, "tcp"]],
    },
    "redis-server.service": {
      cpu: 1.1,
      memory: 380 * MIB,
      ports: [[6379, "tcp"]],
    },
    "ssh.service": { cpu: 0.1, memory: 6 * MIB, ports: [[22, "tcp"]] },
    "systemd-journald.service": { cpu: 0.2, memory: 64 * MIB },
    "systemd-resolved.service": {
      cpu: 0.1,
      memory: 12 * MIB,
      ports: [
        [53, "udp"],
        [53, "tcp"],
      ],
    },
    "t3code.service": { cpu: 86, memory: 840 * MIB, ports: [[3773, "tcp"]] },
    "tailscaled.service": {
      cpu: 0.8,
      memory: 48 * MIB,
      ports: [[41_641, "udp"]],
    },
  } satisfies Record<string, Usage>)
);

const withUsage = (
  each: (typeof SERVICES)[number],
  index: number,
  sockets: boolean
) => {
  const running = each.active === "active" && each.sub === "running";
  const usage = USAGE.get(each.unit);

  const read = {
    ...each,
    cpu: running ? (usage?.cpu ?? 0) : null,
    memory: running ? (usage?.memory ?? ((index % 7) + 2) * MIB) : null,
    pid: running ? 600 + index * 53 : null,
  };

  return sockets
    ? {
        ...read,
        ports: running
          ? (usage?.ports ?? []).map(([port, protocol]) => ({ port, protocol }))
          : [],
      }
    : read;
};

const RESTARTABLE = new Set(["active running", "activating auto-restart"]);

const JOURNAL_CUT_AT = 300;
const MAX_JOURNAL_LINES = 500;
const UPDATES_MS = 45 * SECOND;
const REBOOT_MS = 20 * SECOND;

const PORTS = [
  [22, "tcp", "*", "sshd"],
  [53, "udp", "localhost", "systemd-resolved"],
  [53, "tcp", "localhost", "systemd-resolved"],
  [80, "tcp", "*", "caddy"],
  [123, "udp", "*", "chronyd"],
  [443, "tcp", "*", "caddy"],
  [443, "udp", "*", "caddy"],
  [2019, "tcp", "localhost", "caddy"],
  [3000, "tcp", "*", "grafana"],
  [3773, "tcp", "*", "node"],
  [3780, "tcp", "*", "bun"],
  [5432, "tcp", "localhost", "postgres"],
  [6379, "tcp", "localhost", "redis-server"],
  [8080, "tcp", "*", "docker-proxy"],
  [9000, "tcp", "*", "minio"],
  [9090, "tcp", "*", "prometheus"],
  [9100, "tcp", "*", "node_exporter"],
  [41_641, "udp", "*", "tailscaled"],
  [44_123, "tcp", "tailscale-ip-1", "tailscaled"],
  [51_820, "udp", "*", null],
] as const;

interface HostOptions {
  readonly extraDisks?: readonly {
    device: string;
    fs: string;
    mount: string;
    total: number;
    used: number;
  }[];
  readonly hardware?: { product: string | null; vendor: string | null };
  readonly ops: readonly string[];
  readonly os?: {
    id: string;
    name: string;
    t3os?: string;
    version: string | null;
  };
  readonly receivedAt: number;
  readonly root: boolean;
  readonly rootUsed: number;
  readonly sockets?: boolean;
  readonly usage: boolean;
}

const host = ({
  extraDisks = [],
  hardware,
  ops,
  os,
  receivedAt,
  root,
  rootUsed,
  sockets = true,
  usage,
}: HostOptions) => {
  const sent = {
    root,
    disks: [
      {
        device: "/dev/vda1",
        fs: "ext4",
        mount: "/",
        total: 500e9,
        used: rootUsed * 1e9,
      },
      {
        device: "/dev/vdb",
        fs: "xfs",
        mount: "/srv",
        total: 2e12,
        used: 1.1e12,
      },
      {
        device: "/dev/vdc1",
        fs: "ext4",
        mount: "/var/lib/docker",
        total: 250e9,
        used: 171e9,
      },
      {
        device: "/dev/vda15",
        fs: "vfat",
        mount: "/boot/efi",
        total: 104e6,
        used: 6e6,
      },
      ...extraDisks,
    ],
    ops: [...ops],
    ports: sockets
      ? PORTS.map(([port, protocol, address, process]) => ({
          address,
          port,
          process,
          protocol,
        }))
      : [],
    processes: PROCESS_NAMES.map((name, index) => ({
      name,
      cpu: Math.round(((PROCESS_NAMES.length - index) ** 2 / 60) * 10) / 10,
      memory: ((index * 7919) % 23) * 96e6 + 4e6,
      pid: 400 + index * 137,
      user: index % 3 === 0 ? "root" : "edge",
    })),
    receivedAt: iso(receivedAt),
    services: SERVICES.map((each, index) =>
      usage ? withUsage(each, index, sockets) : { ...each }
    ),
    swap: { total: 4e9, used: 0.6e9 },
    updates: root
      ? {
          checkedAt: iso(receivedAt - 40 * MINUTE),
          pending: 14,
          rebootRequired: true,
          security: 4,
        }
      : null,
  } satisfies Machine["host"];

  return usage ? { ...sent, hardware, os } : sent;
};

const ALL_OPS = [
  "restart-unit",
  "journal",
  "updates",
  "reboot",
  ...PROJECT_OPS,
  ...DATABASE_OPS,
  "connections",
];

const TELLS = { version: "0.3.0" };

const TOO_OLD = { version: "0.2.0" };

const REPORTED_MS = 20 * SECOND;

const FAKE_KEY = "fakeHubKeyFakeHubKeyFakeHubKeyFakeHubKey000";

const SILENT_HOSTS = new Set(["node-8"]);

type Chosen = Omit<NonNullable<Machine["chosen"]>, "skills"> & {
  readonly skillRefs?: readonly string[];
};

export type FakeMachine = Omit<Machine, "chosen" | "otherAgents" | "t3Work"> & {
  chosen: Chosen | null;
  otherAgents?: FakeAgents;
  t3Work?: FakeWork;
};

const newNode = (
  name: string,
  ops: readonly string[] = ALL_OPS,
  daemon: FakeMachine["daemon"] = TELLS
) =>
  [
    name,
    {
      daemon,
      name,
      apps: [],
      chosen: null,
      devbox: DAEMON,
      here: false,
      host: host({
        ops,
        os: { id: "ubuntu", name: "Ubuntu", version: "26.04" },
        receivedAt: started - MINUTE,
        root: true,
        rootUsed: 24,
        usage: false,
      }),
      installed: null,
      kind: "vm",
      latencyMs: 16,
      rex: null,
      runs: [],
      spoke: "trusted",
      state: "online",
      t3: null,
      tailscale: tailscale(`tailscale-ip-${name}`),
      tunnel: null,
      units: [unit("devbox-spoke.service")],
      vitals: {
        ...vitals(0.1, 6, 24, 3.2),
        bootedAt: iso(started - 26 * 60 * MINUTE),
        cores: 4,
      },
    },
  ] satisfies [string, FakeMachine];

const machines = new Map<string, FakeMachine>([
  [
    "edge-7",
    {
      accounts: manyAccounts(started),
      apps: [
        { id: "rex", running: true, version: "0.4.0" },
        { id: "agent-browser", running: false, version: "0.9.1" },
        { id: "board", running: false, version: "0.2.0" },
      ],
      chosen: {
        agents: ["claude", "codex"],
        anyTool: true,
        apps: ["t3", "rex"],
        tools: toolsOf("node", "ripgrep", "jq"),
        skillRefs: [
          "vercel/turborepo@turborepo",
          "acme-tools/agent-skills@grill-me",
          "acme-tools/agent-skills@write-tests",
        ],
      },
      copying: { off: [], signsIn: true, unlisted: 0 },
      daemon: TELLS,
      devbox: DAEMON,
      doctor: {
        checkedAt: iso(started - 25 * MINUTE),
        failed: [
          {
            check: "sandbox.firewall",
            detail: "no t3os rules are loaded",
            status: "FAIL",
          },
          {
            check: "limits.disk",
            detail: "/ has 9% of its 500 GB left",
            status: "WARN",
          },
        ],
      },
      here: true,
      host: host({
        extraDisks: [
          {
            device: "/dev/vdd1",
            fs: "ext4",
            mount: "/home/example",
            total: 1e12,
            used: 0.95e12,
          },
          {
            device: "/dev/sr0",
            fs: "iso9660",
            mount: "/media/example/ubuntu-26.04-live-server-amd64",
            total: 2.1e9,
            used: 2.1e9,
          },
        ],
        hardware: { product: "Droplet", vendor: "DigitalOcean" },
        ops: ALL_OPS,
        os: { id: "ubuntu", name: "Ubuntu", t3os: "0.0.5", version: "26.04" },
        receivedAt: started - 2 * MINUTE,
        root: true,
        rootUsed: 90,
        usage: true,
      }),
      installed: {
        agents: ["claude", "codex"],
        tools: toolsOf("node", "python", "go", "ripgrep", "jq", "shellcheck"),
      },
      kind: "vm",
      latencyMs: 9,
      name: "edge-7",
      rex: {
        dnsName: null,
        sessions: [
          {
            id: "s1",
            label: "devbox",
            programs: [
              { app: "claude", name: "claude", status: "working" },
              {
                app: "codex",
                block: "Wants to run bun install",
                name: "codex",
                status: "blocked",
              },
            ],
          },
        ],
        startedAt: iso(started - 5 * 60 * MINUTE),
        version: "0.4.0",
      },
      runs: [],
      skills: summaryOf(EDGE_SKILLS),
      spoke: "trusted",
      state: "online",
      t3: t3("edge-7", "0.0.30", 42),
      otherAgents: agentsBesideRex(started),
      t3Work: threadsAtWork(started),
      tailscale: tailscale("tailscale-ip-1"),
      tunnel: null,
      units: [
        unit("t3code.service"),
        unit("devbox-spoke.service"),
        unit("rex.service"),
      ],
      users: threeUsers(started),
      vitals: {
        ...vitals(0.3, 18, 210, 21.4, { received: 310_000, sent: 90_000 }),
        bootedAt: iso(started - 12 * 24 * 60 * MINUTE),
        cores: 8,
      },
    },
  ],
  [
    "build-2",
    {
      accounts: oneAccount(started),
      apps: [],
      chosen: {
        agents: ["claude"],
        apps: [],
        tools: ["node", "go"],
        skillRefs: [
          "vercel/turborepo",
          "vercel-labs/agent-skills@react-best-practices",
        ],
      },
      devbox: DAEMON,
      doctor: { checkedAt: iso(started - 40 * MINUTE), failed: [] },
      here: false,
      installed: { agents: ["claude"], tools: ["node"] },
      kind: "vm",
      latencyMs: 34,
      name: "build-2",
      os: { id: "ubuntu", name: "Ubuntu", t3os: "0.0.8", version: "26.04" },
      rex: null,
      runs: [],
      skills: summaryOf(BUILD_SKILLS),
      spoke: "trusted",
      state: "online",
      t3: t3("build-2", "0.0.28", 118),
      t3Work: UNKNOWN_DATABASE,
      tailscale: tailscale("tailscale-ip-2"),
      tunnel: null,
      units: [
        unit("t3code.service", "activating", 14),
        unit("devbox-spoke.service"),
        unit("devbox-board.service", "failed", 3),
      ],
      vitals: {
        ...vitals(0.7, 27, 430, 63.2, { received: 2_400_000, sent: 180_000 }),
        cores: 16,
      },
      workspace: {
        heardAt: iso(started - MINUTE),
        missing: null,
        user: "dev",
      },
    },
  ],
  [
    "lab-3",
    {
      apps: [],
      chosen: null,
      devbox: null,
      here: false,
      host: host({
        hardware: { product: "N650DU", vendor: "Notebook" },
        ops: ALL_OPS,
        os: { id: "fedora", name: "Fedora Linux", version: "41" },
        receivedAt: started - 3 * 60 * MINUTE,
        root: false,
        rootUsed: 355,
        usage: true,
      }),
      installed: null,
      kind: "computer",
      name: "lab-3",
      rex: null,
      runs: null,
      spoke: null,
      state: "offline",
      t3: null,
      tailscale: tailscale("tailscale-ip-3", false),
      tunnel: null,
      units: null,
      vitals: null,
    },
  ],
  [
    "node-8",
    {
      apps: [],
      chosen: null,
      daemon: TELLS,
      devbox: DAEMON,
      here: false,
      host: host({
        ops: [],
        receivedAt: started - 25 * MINUTE,
        root: true,
        rootUsed: 180,
        usage: false,
      }),
      installed: null,
      kind: "vm",
      latencyMs: 27,
      name: "node-8",
      rex: null,
      runs: [],
      spoke: "trusted",
      state: "online",
      t3: null,
      tailscale: tailscale("tailscale-ip-8"),
      tunnel: null,
      units: [unit("devbox-spoke.service")],
      vitals: {
        ...vitals(0.5, 12, 180, 14.2),
        bootedAt: iso(started - 40 * 24 * 60 * MINUTE),
        cores: 4,
      },
    },
  ],
  newNode(
    "node-9",
    ALL_OPS.filter((op) => op !== "connections"),
    TOO_OLD
  ),
  ...["node-10", "node-11"].map((name) => newNode(name)),
  newNode("node-12", ["database", "remove-database"]),
  [
    "box-6",
    {
      apps: [],
      chosen: null,
      devbox: null,
      here: false,
      installed: null,
      kind: "vm",
      lastHeard: iso(started - BOX_SILENT_MS),
      name: "box-6",
      rex: null,
      runs: null,
      spoke: null,
      state: "offline",
      t3: null,
      tailscale: null,
      tunnel: null,
      units: null,
      vitals: null,
    },
  ],
  [
    "desk-9",
    {
      apps: [],
      chosen: null,
      devbox: null,
      here: false,
      installed: null,
      kind: "windows",
      name: "desk-9",
      rex: null,
      runs: null,
      spoke: null,
      state: "online",
      t3: null,
      tailscale: { ...tailscale("tailscale-ip-9"), os: "windows" },
      tunnel: null,
      units: null,
      vitals: null,
    },
  ],
  [
    "win-1",
    {
      apps: [],
      chosen: { agents: ["claude"], apps: ["t3"], tools: [], skillRefs: [] },
      devbox: null,
      here: false,
      installed: null,
      kind: "windows",
      latencyMs: 21,
      name: "win-1",
      rex: null,
      runs: null,
      spoke: "untrusted",
      state: "online",
      t3: null,
      tailscale: { ...tailscale("tailscale-ip-4"), os: "windows" },
      tunnel: null,
      units: null,
      vitals: {
        ...vitals(0.4, 9, 120),
        bootedAt: iso(started - 3 * 60 * MINUTE),
      },
    },
  ],
  [
    "core-4",
    {
      apps: [],
      chosen: null,
      devbox: null,
      here: false,
      host: host({
        hardware: { product: "vServer", vendor: "Hetzner" },
        ops: ALL_OPS,
        os: { id: "debian", name: "Debian GNU/Linux", version: "12" },
        receivedAt: started,
        root: true,
        rootUsed: 300,
        sockets: false,
        usage: true,
      }),
      installed: null,
      kind: "vm",
      latencyMs: 18,
      name: "core-4",
      rex: null,
      runs: null,
      spoke: "untrusted",
      state: "online",
      t3: null,
      tailscale: tailscale("tailscale-ip-6"),
      tunnel: null,
      units: null,
      vitals: {
        ...vitals(0.6, 22, 300, 31.5),
        bootedAt: iso(started - 6 * 24 * 60 * MINUTE),
        cores: 8,
      },
    },
  ],
  [
    "mini-5",
    {
      accounts: oneAccount(started),
      apps: [],
      chosen: {
        agents: ["claude"],
        apps: ["t3"],
        tools: ["node"],
      },
      devbox: { commit: null, version: "0.1.0" },
      here: false,
      installed: { agents: ["claude"], tools: ["node"] },
      kind: "mac",
      latencyMs: 15,
      name: "mini-5",
      rex: null,
      runs: [],
      spoke: "trusted",
      state: "online",
      t3: t3("mini-5", "0.0.30", 61),
      otherAgents: NO_AGENTS,
      t3Work: quietThreads(started),
      tailscale: { ...tailscale("tailscale-ip-5"), os: "macOS" },
      tunnel: null,
      units: [],
      vitals: {
        ...vitals(0.2, 11, 96, 8.5, { received: 14_000, sent: 3000 }),
        bootedAt: iso(started - 2 * 24 * 60 * MINUTE),
        cores: 10,
      },
    },
  ],
]);

const PARK_MILLER = 2_147_483_647;

const seeded = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 48_271) % PARK_MILLER;

    return state / PARK_MILLER;
  };
};

const BUILD_DOWN = [HISTORY - 560, HISTORY - 500] as const;

const LEFT_AT = new Map([
  ["lab-3", HISTORY - 180],
  ["box-6", HISTORY - BOX_SILENT_MS / MINUTE],
]);

const offlineAt = (name: string, index: number) => {
  const outage = index >= BUILD_DOWN[0] && index < BUILD_DOWN[1];
  const left = LEFT_AT.get(name);

  return (
    (name === "build-2" && outage) || (left !== undefined && index >= left)
  );
};

const seriesOf = (
  name: string,
  seed: number,
  curve: (day: number, noise: number) => number
) => {
  const noise = seeded(seed);

  return Array.from({ length: HISTORY }, (_, index) => {
    const value = Math.round(curve(index / (HISTORY - 1), noise() - 0.5));

    return offlineAt(name, index) ? null : Math.max(0, value);
  });
};

const wave = (day: number, peakAt: number) =>
  Math.cos((day - peakAt) * 2 * Math.PI);

const HISTORIES = new Map(
  Object.entries({
    "build-2": {
      latency: seriesOf(
        "build-2",
        11,
        (day, n) => 30 + wave(day, 0.6) * 6 + n * 12
      ),
      vitals: {
        disk: seriesOf("build-2", 12, (day, n) => 82 + day * 4 + n * 0.6),
        load: seriesOf(
          "build-2",
          13,
          (day, n) => 55 + wave(day, 0.7) * 20 + n * 18
        ),
        cpu: seriesOf(
          "build-2",
          15,
          (day, n) => 48 + wave(day, 0.7) * 22 + n * 24
        ),
        network: seriesOf(
          "build-2",
          16,
          (day, n) =>
            600 +
            wave(day, 0.62) * 450 +
            n * 300 +
            (Math.abs(day - 0.4) < 0.01 ? 3800 : 0)
        ),
        memory: seriesOf(
          "build-2",
          14,
          (day, n) => 35 + day ** 1.6 * 49 + n * 3
        ),
      },
    },
    "edge-7": {
      latency: seriesOf(
        "edge-7",
        21,
        (day, n) => 8 + wave(day, 0.4) * 2 + n * 4
      ),
      vitals: {
        disk: seriesOf("edge-7", 22, (day, n) => 41 + day + n * 0.4),
        load: seriesOf(
          "edge-7",
          23,
          (day, n) =>
            22 +
            wave(day, 0.55) * 8 +
            n * 12 +
            (Math.abs(day - 0.81) < 0.012 ? 52 : 0)
        ),
        cpu: seriesOf(
          "edge-7",
          25,
          (day, n) => 18 + wave(day, 0.55) * 9 + n * 14
        ),
        memory: seriesOf(
          "edge-7",
          24,
          (day, n) => 54 + wave(day, 0.5) * 4 + n * 4
        ),
      },
    },
    "lab-3": {
      latency: seriesOf("lab-3", 31, (_day, n) => 64 + n * 14),
      vitals: {
        disk: seriesOf("lab-3", 32, () => 71),
        load: seriesOf(
          "lab-3",
          33,
          (day, n) => 18 + wave(day, 0.3) * 10 + n * 10
        ),
        memory: seriesOf("lab-3", 34, (_day, n) => 47 + n * 6),
      },
    },
    "win-1": {
      latency: seriesOf(
        "win-1",
        41,
        (day, n) => 19 + wave(day, 0.65) * 4 + n * 8
      ),
      vitals: {
        disk: seriesOf("win-1", 42, () => 24),
        load: seriesOf(
          "win-1",
          43,
          (day, n) => 38 + wave(day, 0.65) * 12 + n * 14
        ),
        memory: seriesOf("win-1", 44, (_day, n) => 28 + n * 4),
      },
    },
  })
);

const HOUR = 60 * MINUTE;
const DAY_HOURS = 24;
const WEEK_DAYS = 7;

const KEPT_HOURS = new Map([
  ["build-2", 720],
  ["edge-7", 720],
  ["lab-3", 60],
  ["win-1", 240],
]);

const knownOf = (values: readonly (number | null)[]) =>
  values.filter((value) => value !== null);

const hoursOf = (
  day: readonly (number | null)[],
  hours: number,
  seed: number
) => {
  const noise = seeded(seed);
  const all = knownOf(day);

  const mean =
    all.reduce((sum, value) => sum + value, 0) / Math.max(1, all.length);

  const average: (number | null)[] = [];
  const peak: (number | null)[] = [];

  for (let ago = hours - 1; ago >= 0; ago -= 1) {
    const slot = ago % DAY_HOURS;
    const end = HISTORY - slot * 60;
    const minutes = knownOf(day.slice(Math.max(0, end - 60), end));
    const back = Math.floor(ago / DAY_HOURS);

    const swing =
      back === 0
        ? 1
        : 1 +
          0.18 * Math.sin((back / WEEK_DAYS) * 2 * Math.PI) +
          (noise() - 0.5) * 0.2;

    if (minutes.length === 0 && back === 0) {
      average.push(null);
      peak.push(null);
    } else {
      const values = minutes.length === 0 ? [mean] : minutes;

      const hourMean =
        values.reduce((sum, value) => sum + value, 0) / values.length;

      average.push(Math.max(0, Math.round(hourMean * swing)));
      peak.push(
        Math.max(
          0,
          Math.round(Math.max(...values) * swing * (1 + noise() * 0.15))
        )
      );
    }
  }

  return { average, peak };
};

const READINGS = ["load", "cpu", "memory", "disk", "network"] as const;

const month = () => ({
  hourAt: iso(Math.floor(Date.now() / HOUR) * HOUR),
  vitals: Object.fromEntries(
    [...machines.keys()].flatMap((name, index) => {
      const usage = HISTORIES.get(name)?.vitals;
      const hours = KEPT_HOURS.get(name) ?? DAY_HOURS;

      if (usage === undefined) {
        return [];
      }

      const days = new Map<string, readonly (number | null)[]>(
        Object.entries(usage)
      );

      return [
        [
          name,
          Object.fromEntries(
            READINGS.map((key, k) => [
              key,
              hoursOf(days.get(key) ?? [], hours, 100 + index * 10 + k),
            ])
          ),
        ],
      ];
    })
  ),
});

const DAY_MINUTES = 24 * 60;

const OLDER_OUTAGES = [
  { machine: "edge-7", at: 4 * DAY_MINUTES + 130, minutes: 25 },
  { machine: "lab-3", at: 8 * DAY_MINUTES + 400, minutes: 15 },
  { machine: "build-2", at: 12 * DAY_MINUTES + 90, minutes: 40 },
  { machine: "win-1", at: 19 * DAY_MINUTES + 600, minutes: 130 },
  { machine: "box-6", at: 23 * DAY_MINUTES + 200, minutes: 190 },
  { machine: "edge-7", at: 26 * DAY_MINUTES + 50, minutes: 10 },
];

const WATCHED_DAYS = new Map([
  ["edge-7", 45],
  ["build-2", 45],
  ["lab-3", 40],
  ["box-6", 38],
  ["win-1", 33],
  ["mini-5", 9],
]);

const WATCHED = Object.fromEntries(
  [...WATCHED_DAYS].map(([name, days]) => [
    name,
    iso(Date.now() - days * DAY_MINUTES * MINUTE),
  ])
);

const OUTAGES = (() => {
  const now = Date.now();
  const minuteAt = (index: number) => iso(now - (HISTORY - index) * MINUTE);

  return [
    ...["lab-3", "box-6"].map((machine) => ({
      machine,
      since: minuteAt(LEFT_AT.get(machine) ?? 0),
      until: null,
    })),
    {
      machine: "build-2",
      since: minuteAt(BUILD_DOWN[0]),
      until: minuteAt(BUILD_DOWN[1]),
    },
    ...OLDER_OUTAGES.map(({ at, machine, minutes }) => ({
      machine,
      since: iso(now - at * MINUTE),
      until: iso(now - (at - minutes) * MINUTE),
    })),
  ];
})();

const lineOf = (name: string) => {
  const up = machines.get(name)?.state === "online" ? "1" : "2";

  return Array.from({ length: HISTORY }, (_, index) =>
    offlineAt(name, index) ? "0" : up
  ).join("");
};

const runsOf = (name: string, now: number) =>
  (runs.get(name) ?? []).map((run) => {
    const shown = Math.min(
      run.lines.length,
      Math.floor((now - run.startedAt) / LINE_MS)
    );

    const done = shown >= run.lines.length;
    const ended = run.failed || (run.code ?? 0) !== 0 ? "failed" : "ok";

    return {
      endedAt: done
        ? (run.endedAt ?? iso(run.startedAt + run.lines.length * LINE_MS))
        : null,
      id: run.id,
      startedAt: iso(run.startedAt),
      status: done ? ended : "running",
      tail: run.lines.slice(Math.max(0, shown - 3), shown),
      what: run.what,
    };
  });

const snapshot = () => {
  const now = Date.now();

  const list = [...machines.values()].map((machine) => {
    const shown = { ...machine, ...demoBackupsOf(machine.name) };

    if (machine.runs !== null) {
      shown.runs = runsOf(machine.name, now);
    }

    if (
      machine.host !== undefined &&
      machine.state !== "offline" &&
      !SILENT_HOSTS.has(machine.name)
    ) {
      shown.host = { ...machine.host, receivedAt: iso(now - REPORTED_MS) };
    }

    if (shown.host !== undefined) {
      shown.host = { ...shown.host, databases: databasesOf(machine.name) };
    }

    return shown;
  });

  return {
    cloudflare,
    backupTroubles: Object.fromEntries([
      ["build-2", "failed"],
      ["node-8", "stale"],
    ]),
    enroll: true,
    generatedAt: iso(now),
    history: {
      latency: Object.fromEntries(
        [...machines.keys()].map((name) => [
          name,
          HISTORIES.get(name)?.latency ?? [],
        ])
      ),
      sampleSeconds: 60,
      startedAt: iso(now - HISTORY * MINUTE),
      states: Object.fromEntries(
        [...machines.keys()].map((name) => [name, lineOf(name)])
      ),
      vitals: Object.fromEntries(
        [...machines.keys()].flatMap((name) => {
          const usage = HISTORIES.get(name)?.vitals;

          return usage === undefined ? [] : [[name, usage]];
        })
      ),
    },
    key: FAKE_KEY,
    latest: { t3: "0.0.30", t3os: "0.0.8" },
    looping: Object.fromEntries([["build-2", ["t3code.service"]]]),
    machines: list,
    outages: OUTAGES,
    tailscale: true,
    watched: WATCHED,
  };
};

/** What `/api/machines` answers with, before a dataset reshapes it. */
export type Snapshot = ReturnType<typeof snapshot>;

const MARK = `${process.pid}.1`;

const NO_USAGE = { cpu: [], disk: [], load: [], memory: [], network: [] };

const eachOf = <None>(names: readonly string[], none: None) =>
  Object.fromEntries(names.map((name) => [name, none]));

const historyFor = (history: Snapshot["history"], { searchParams }: URL) => {
  const marked = { ...history, mark: MARK, samples: HISTORY };

  return searchParams.get("since") === MARK
    ? {
        ...marked,
        latency: eachOf(Object.keys(history.latency), []),
        since: MARK,
        states: eachOf(Object.keys(history.states), ""),
        vitals: eachOf(Object.keys(history.vitals), NO_USAGE),
      }
    : marked;
};

const later = async (ms = SLOW_MS) => {
  await Bun.sleep(ms);
};

const startRun = (
  name: string,
  what: string,
  { code = 0, lines = RUN_LINES }: Partial<Pick<FakeRun, "code" | "lines">> = {}
) => {
  const id = `${iso(Date.now()).replaceAll(/[-:.]/gu, "")}-${what}`;
  const list = runs.get(name) ?? [];

  list.unshift({
    endedAt: null,
    startedAt: Date.now(),
    code,
    id,
    lines,
    what,
  });
  runs.set(name, list);

  return id;
};

const endedAs = (code: number) => (code === 0 ? "ok" : "failed");

const readLog = (name: string, url: URL) => {
  const run = runs
    .get(name)
    ?.find(({ id }) => id === url.searchParams.get("run"));

  if (run === undefined) {
    return Response.json({ error: "No such run" }, { status: HTTP_NOT_FOUND });
  }

  const from = Number(url.searchParams.get("from") ?? "0");

  const shown = Math.min(
    run.lines.length,
    Math.floor((Date.now() - run.startedAt) / LINE_MS)
  );

  const done = shown >= run.lines.length;
  const { code = 0 } = run;

  return Response.json({
    code: done ? code : null,
    endedAt: done ? iso(Date.now()) : null,
    lines: run.lines.slice(from, shown),
    live: null,
    more: !done,
    next: shown,
    status: done ? endedAs(code) : "running",
    from,
  });
};

const BOARD = {
  board: "read",
  tasks: [
    {
      channel: "devbox",
      claimedBy: "claude",
      id: "t1",
      state: "claimed",
      text: "Tighten the press state on every button",
    },
    {
      channel: "shop",
      claimedBy: null,
      id: "t2",
      state: "open",
      text: "Write down how a refund is made",
    },
  ],
  threads: [
    {
      at: iso(started - 12 * MINUTE),
      by: "claude",
      channel: "devbox",
      id: "m1",
      last: null,
      replies: 2,
      text: "Started on the hub page audit.",
    },
  ],
  v: 1,
};

const updating = new Map<string, number>();

const UPGRADED = [
  "Starting unattended upgrades script",
  "Packages that will be upgraded: libssl3 openssl",
  "Writing dpkg log to /var/log/unattended-upgrades/unattended-upgrades-dpkg.log",
  "Unpacking libssl3 over the installed version",
  "Setting up openssl",
  "All upgrades installed",
];

const lineOfJournal = (
  asked: string,
  failing: boolean,
  index: number,
  count: number
) => {
  if (asked === "devbox-updates.service") {
    return `unattended-upgrade[4120]: ${UPGRADED[index % UPGRADED.length]}`;
  }

  if (failing && index >= count - 3) {
    return [
      `${asked}: Main process exited, code=exited, status=1/FAILURE`,
      `${asked}: Failed with result 'exit-code'.`,
      `Failed to start ${asked}.`,
    ][index - (count - 3)];
  }

  return `${asked.replace(/\.service$/u, "")}[${900 + (index % 40)}]: handled request ${index + 1} in ${(index * 13) % 90} ms`;
};

const journalLines = (asked: string, count: number) => {
  const failing =
    SERVICES.find((each) => each.unit === asked)?.active === "failed";

  return Array.from({ length: count }, (_, index) => {
    const at = new Date(Date.now() - (count - index) * 7 * SECOND)
      .toISOString()
      .slice(5, 19)
      .replace("T", " ");

    return `${at} edge ${lineOfJournal(asked, failing, index, count)}`;
  });
};

const UNIT_NAME = /^[A-Za-z0-9][A-Za-z0-9@_.:-]{0,246}\.service$/u;

const UPDATE_LINES_MS = 3 * SECOND;

const journalKept = (asked: string, machine: FakeMachine) => {
  if (asked === "devbox-updates.service") {
    const until = updating.get(machine.name);

    return until === undefined
      ? 0
      : Math.max(
          1,
          Math.floor((Date.now() - (until - UPDATES_MS)) / UPDATE_LINES_MS)
        );
  }

  return machine.host?.services.some((each) => each.unit === asked) === true
    ? Number.POSITIVE_INFINITY
    : 0;
};

const restartUnit = async (request: Request, machine: FakeMachine) => {
  const body = z
    .object({ unit: z.string() })
    .safeParse(await request.json().catch(() => null));

  const asked = body.success ? body.data.unit : "";
  const found = machine.host?.services.find((each) => each.unit === asked);
  const { name } = machine;

  if (asked === "devboxd.service") {
    return refuse(
      HTTP_BAD_REQUEST,
      "Restarting devboxd.service would cut off devboxd's answer, so a hub cannot ask for it."
    );
  }

  if (ONESHOTS.has(asked)) {
    return refuse(
      HTTP_CONFLICT,
      `${name} runs that unit as a one-off job, and a hub restarts services and runs no one-off jobs. If it should run again, run it on ${name} yourself.`
    );
  }

  if (
    found === undefined ||
    (found.active !== "failed" &&
      !RESTARTABLE.has(`${found.active} ${found.sub}`))
  ) {
    return refuse(
      HTTP_CONFLICT,
      `devboxd on ${name} does not see that unit running a process or failed, and it restarts only a service that runs one or that failed. To run it again, restart it on ${name} yourself.`
    );
  }

  Object.assign(found, {
    active: "active",
    restarts: found.restarts + 1,
    since: iso(Date.now()),
    sub: "running",
  });

  return Response.json({ restarted: asked });
};

const readJournal = (url: URL, machine: FakeMachine) => {
  const asked = url.searchParams.get("unit") ?? "";
  const count = Number(url.searchParams.get("lines") ?? "200");

  if (!Number.isInteger(count) || count < 1 || count > MAX_JOURNAL_LINES) {
    return refuse(
      HTTP_BAD_REQUEST,
      `A journal read asks for 1 to ${MAX_JOURNAL_LINES} lines.`
    );
  }

  if (!UNIT_NAME.test(asked)) {
    return refuse(
      HTTP_BAD_REQUEST,
      "A unit is a name that ends in .service, of letters, digits and @ _ . : -, starting with a letter or digit."
    );
  }

  const kept = journalKept(asked, machine);
  const cut = count > JOURNAL_CUT_AT && kept > JOURNAL_CUT_AT;
  const lines = journalLines(asked, Math.min(count, kept, JOURNAL_CUT_AT));

  return Response.json({ cut, lines, unit: asked });
};

const startUpdates = (machine: FakeMachine) => {
  const { name } = machine;

  if ((updating.get(name) ?? 0) > Date.now()) {
    return refuse(
      HTTP_CONFLICT,
      `${name} is already installing security updates. The journal of devbox-updates.service on it shows how they go.`
    );
  }

  updating.set(name, Date.now() + UPDATES_MS);

  return Response.json(
    { started: "devbox-updates.service" },
    { status: HTTP_ACCEPTED }
  );
};

const reboot = (machine: FakeMachine) => {
  const was = machine.state;

  machine.state = "offline";
  setTimeout(() => {
    machine.state = was;
    machine.vitals =
      machine.vitals === null
        ? null
        : { ...machine.vitals, bootedAt: iso(Date.now()) };
  }, REBOOT_MS);

  return Response.json({ rebooting: true }, { status: HTTP_ACCEPTED });
};

const ROOT_OPS = new Set(ALL_OPS);

const REMOVES = new Map([
  ["database", "remove-database"],
  ["project", "remove-project"],
]);

const opOf = (request: Request, what: string) =>
  request.method === "DELETE" ? (REMOVES.get(what) ?? what) : what;

const CONNECTED =
  "That project is connected to a database. Disconnect it first, then remove the project.";

const unreachedBy = ({
  name,
  spoke,
  state,
}: Pick<FakeMachine, "name" | "spoke" | "state">) => {
  if (state === "offline" || spoke === null) {
    return refuse(
      HTTP_CONFLICT,
      `The daemon on ${name} does not answer this hub, so nothing was done. Check that ${name} is on, then try again. If you code on it, run devbox up there.`
    );
  }

  return spoke === "untrusted"
    ? refuse(
        HTTP_CONFLICT,
        `${name} does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it.`
      )
    : null;
};

const rootOp = async (
  request: Request,
  url: URL,
  machine: FakeMachine,
  op: string
) => {
  const { name } = machine;
  const unreached = unreachedBy(machine);

  if (unreached !== null) {
    return unreached;
  }

  if (machine.host === undefined) {
    return refuse(
      HTTP_CONFLICT,
      `${name} does not run devboxd, which a hub needs for this, so nothing was done. docs/daemon.md says how to install it.`
    );
  }

  if (!(machine.host.ops ?? []).includes(op)) {
    return refuse(
      HTTP_FORBIDDEN,
      `${name} does not allow this, so nothing was done. Root on ${name} can allow it: docs/daemon.md and the page of ${name} on this hub say how.`
    );
  }

  if (DATABASE_OPS.includes(op)) {
    return await databaseOp(request, url, name);
  }

  if (
    op === "remove-project" &&
    isConnected(name, url.searchParams.get("project") ?? "")
  ) {
    return refuse(HTTP_CONFLICT, CONNECTED);
  }

  if (PROJECT_OPS.includes(op)) {
    const dataset = datasetOf(request);

    return await projectOp(request, url, { dataset, op, machine: name });
  }

  if (op === "connections") {
    return connectionsOf(name, datasetOf(request));
  }

  if (op === "journal") {
    return readJournal(url, machine);
  }

  if (op === "updates") {
    return startUpdates(machine);
  }

  return op === "reboot"
    ? reboot(machine)
    : await restartUnit(request, machine);
};

const gone = new Set<string>();

const forget = (request: Request, url: URL, name: string) => {
  const dataset = datasetOf(request);
  const shown = decodeURIComponent(url.pathname.split("/").at(3) ?? "");

  if (dataset === "demo") {
    machines.delete(name);
  } else {
    gone.add(`${dataset}/${shown}`);
  }

  leaveSetups(dataset, shown);
};

const fleetFor = (request: Request) => {
  const dataset = datasetOf(request);
  const fleet = snapshotIn(dataset, snapshot());

  return {
    ...fleet,
    machines: fleet.machines.filter(
      ({ name }) => !gone.has(`${dataset}/${name}`)
    ),
  };
};

const machineRoute = async (request: Request, url: URL, parts: string[]) => {
  const [name = "", what = ""] = parts;

  if (what === "" && request.method === "DELETE") {
    await later();
    forget(request, url, name);

    return new Response(null, { status: HTTP_NO_CONTENT });
  }

  if (what === "log") {
    return readLog(name, url);
  }

  const isMade = setupFleet(datasetOf(request)) !== null;

  if (!machines.has(name) && !isMade) {
    return refuse(HTTP_NOT_FOUND, "No machine has that name.");
  }

  if (what === "board") {
    return Response.json(BOARD);
  }

  await later();

  const machine = machines.get(name);

  if (ROOT_OPS.has(what) && machine !== undefined) {
    return await rootOp(request, url, machine, opOf(request, what));
  }

  if (what === "update") {
    return Response.json(
      { run: startRun(name, what) },
      { status: HTTP_ACCEPTED }
    );
  }

  if (what === "leave") {
    forget(request, url, name);

    return Response.json({});
  }

  return Response.json(
    { error: "The fake hub does not do that." },
    { status: HTTP_NOT_FOUND }
  );
};

const shownNow = (request: Request) => {
  const dataset = datasetOf(request);

  const shown = withNumbers(
    withStorage(
      request,
      withSignIns(
        request,
        withCopies(request, withMemoryBackups(request, fleetFor(request)), {
          placeOf: (name) => `${dataset}/${name}`,
          runsOf: (name) => runsOf(demoNameOf(dataset, name), Date.now()),
        })
      )
    )
  );

  return setupFleet(dataset) === null
    ? shown
    : {
        ...shown,
        machines: shown.machines.map((each) => withFolderOf(dataset, each)),
      };
};

interface ShownRoute {
  readonly demoName: string;
  readonly shownName: string;
  readonly what: string;
}

const shownRoute = async (
  request: Request,
  { demoName, shownName, what }: ShownRoute
) => {
  await later();

  const { machines: shown } =
    what === "sign-in" || setupFleet(datasetOf(request)) !== null
      ? shownNow(request)
      : fleetFor(request);

  const index = shown.findIndex((each) => each.name === shownName);
  const machine = shown[index];

  if (machine === undefined) {
    return refuse(HTTP_NOT_FOUND, "No machine has that name.");
  }

  const unreached = unreachedBy(machine);

  if (unreached !== null) {
    return unreached;
  }

  if (what === "sign-in") {
    return await signInOp(request, machine);
  }

  const start = ({
    what: ran,
    ...run
  }: Pick<FakeRun, "code" | "lines" | "what">) => ({
    id: startRun(demoName, ran, run),
    takesMs: run.lines.length * LINE_MS,
  });

  if (what === "aside" || what === "link") {
    await later();

    return await (what === "aside" ? asideOp : linkOp)(request, machine);
  }

  if (what === "clean") {
    return await cleanOp(request, {
      machine,
      startRun: (run) => start({ ...run, what }),
    });
  }

  if (what === "apply" || what === "copy") {
    const op = {
      machine,
      place: `${datasetOf(request)}/${machine.name}`,
      startRun: (run: Pick<FakeRun, "code" | "lines">) =>
        start({ ...run, what }),
    };

    return await (what === "apply"
      ? applyOp(request, op)
      : copyOp(request, op));
  }

  return await memoryOp(request, { index, machine, startRun: start });
};

const SHOWN_ACTS = new Set([
  "apply",
  "aside",
  "backup-memory",
  "clean",
  "copy",
  "link",
  "sign-in",
]);

const enroll = async (request: Request) => {
  await later();

  const body = enrollSchema.safeParse(await request.json().catch(() => null));
  const template = machines.get("edge-7");

  if (!body.success || template === undefined) {
    return refuse(HTTP_BAD_REQUEST, 'Send {"name": "<machine name>"}.');
  }

  const { name } = body.data;

  gone.delete(`${datasetOf(request)}/${name}`);

  const report = (own: Machine["host"]) => {
    machines.set(name, {
      ...template,
      here: false,
      host: own,
      name,
      rex: null,
    });
  };

  setTimeout(() => {
    report(arrivingHost(request, template.host));
  }, JOIN_MS);

  if (getsDocker(request)) {
    setTimeout(() => {
      report(template.host);
    }, 2 * JOIN_MS);
  }

  return Response.json(
    {
      code: "fake-join-code-0123456789",
      expiresAt: iso(Date.now() + CODE_MS),
      name,
    },
    { status: HTTP_CREATED }
  );
};

const connect = async (request: Request) => {
  await later();

  const body = connectSchema.safeParse(await request.json().catch(() => null));

  if (!body.success) {
    return refuse(
      HTTP_BAD_REQUEST,
      'Send {"token": "<Cloudflare API token>"}, with "account" and "zone" when the token sees more than one.'
    );
  }

  const { account, zone } = body.data;

  if (account === undefined) {
    return Response.json({ accounts: ACCOUNTS }, { status: HTTP_CONFLICT });
  }

  if (zone === undefined) {
    return Response.json({ zones: ZONES }, { status: HTTP_CONFLICT });
  }

  cloudflare = { kind: "token", zone };

  return Response.json(cloudflare);
};

const cloudflareRoute = async (request: Request) => {
  if (request.method === "PUT") {
    return await connect(request);
  }

  if (request.method === "DELETE") {
    await later();
    cloudflare = null;

    return new Response(null, { status: HTTP_NO_CONTENT });
  }

  return refuse(HTTP_METHOD_NOT_ALLOWED, "Use PUT or DELETE.");
};

const HTTP_BAD_GATEWAY = 502;
const SEARCH_SLOW_MS = 2500;
const SEARCH_BROKEN = "broken";
const SEARCH_SLOW = "slow";

const FOUND = [
  { installs: 96_303, ref: "vercel/turborepo@turborepo" },
  { installs: 41_870, ref: "vercel-labs/agent-skills@react-best-practices" },
  { installs: 12_400, ref: "vercel-labs/agent-skills@web-design-guidelines" },
  { installs: 3120, ref: "acme-tools/agent-skills@grill-me" },
  { installs: 860, ref: "acme-tools/agent-skills@write-tests" },
  { installs: 1, ref: "acme-tools/review-kit@review-pr" },
  { installs: 0, ref: "acme-tools/review-kit@review-deps" },
];

const skillsRoute = async (url: URL) => {
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

  if (q.length < 2 || q.length > 64) {
    return Response.json(
      {
        error: "Search for 2 to 64 characters, as in /api/skills?q=turborepo.",
      },
      { status: HTTP_BAD_REQUEST }
    );
  }

  await later(q === SEARCH_SLOW ? SEARCH_SLOW_MS : SLOW_MS / 2);

  if (q === SEARCH_BROKEN) {
    return Response.json(
      { error: "skills.sh did not answer the search." },
      { status: HTTP_BAD_GATEWAY }
    );
  }

  return Response.json({
    skills: FOUND.filter(({ ref }) => ref.includes(q)),
  });
};

const repoRoute = async (url: URL, dataset: Dataset) => {
  await later(SLOW_MS);

  return repoReply(url, dataset);
};

const CALLBACK = "/api/auth/callback/github";

const authRoute = async (request: Request, path: readonly string[]) => {
  const at = path.join("/");

  if (at === "sign-in/social" && request.method === "POST") {
    if (!SET_UP) {
      return refuse(
        HTTP_SERVICE_UNAVAILABLE,
        "GitHub sign-in is not set up on this hub."
      );
    }

    await later();

    const origin = request.headers.get("origin") ?? new URL(request.url).origin;

    return Response.json({
      redirect: true,
      url: `${origin}${CALLBACK}?code=fake-code&state=fake-state`,
    });
  }

  if (at === "callback/github" && SET_UP) {
    signedIn = true;

    return new Response(null, {
      headers: { location: "/" },
      status: HTTP_FOUND,
    });
  }

  return refuse(HTTP_NOT_FOUND, "Not here");
};

const loginRoute = (request: Request) => {
  if (request.method !== "GET") {
    return refuse(HTTP_METHOD_NOT_ALLOWED, "Sign in with GitHub.");
  }

  const role = roleIn(request);
  const account = userOf(datasetOf(request), USER);
  const guest = { ...account, request: standingIn(request) };

  return Response.json(
    SET_UP
      ? {
          guest: signedIn && role === null ? guest : null,
          signIn: "ready",
          user: signedIn && role !== null ? { ...account, role } : null,
        }
      : { signIn: "not-set-up", user: null }
  );
};

const withDatabases = (dataset: Dataset, shown: Snapshot) => ({
  ...shown,
  machines: shown.machines.map((machine) =>
    machine.host?.databases === undefined
      ? machine
      : {
          ...machine,
          host: {
            ...machine.host,
            databases: databasesIn(
              dataset,
              machine.name,
              machine.host.databases
            ),
          },
        }
  ),
});

const READS = new Map<
  string,
  (url: URL, dataset: Dataset) => Promise<Response> | Response
>([
  ["repo", repoRoute],
  ["settings", () => Response.json(SETTINGS)],
  ["skills", skillsRoute],
]);

const slowDotfiles = async (request: Request, ...path: string[]) => {
  if (request.method !== "GET") {
    await later(SLOW_MS / 2);
  }

  return await dotfilesRoute(request, ...path);
};

const setupMachinesOf = async (request: Request) => {
  const now = shownNow(request);
  const { data } = snapshotSchema.safeParse(now);
  const shown = data?.machines ?? [];

  const lists = await requestLists(shown, async (path) => {
    await Promise.resolve();

    return skillsReply(
      request,
      now.machines,
      decodeURIComponent(path.split("/").at(-2) ?? "")
    );
  });

  return withFolders(shown, lists.ok ? lists.value : null, !lists.ok);
};

const runSchema = z.object({ run: z.string() });

const refusalSchema = z.object({ error: z.string() });

const copyFor = async (request: Request, name: string, lists: CopyLists) => {
  const dataset = datasetOf(request);

  const machine = shownNow(request).machines.find((each) => each.name === name);

  if (machine === undefined) {
    return { why: `${name} did not answer.` };
  }

  const response = await copyOp(
    new Request(request.url, { body: JSON.stringify(lists), method: "POST" }),
    {
      machine,
      place: `${dataset}/${name}`,
      startRun: ({ code = 0, lines }) => ({
        id: startRun(demoNameOf(dataset, name), "copy", { code, lines }),
        takesMs: lines.length * LINE_MS,
      }),
    }
  );

  const said: unknown = await response.json();
  const run = runSchema.safeParse(said);

  return run.success
    ? { run: run.data.run }
    : { why: refusalSchema.parse(said).error };
};

const slowSetups = async (request: Request, ...path: string[]) => {
  await later(SLOW_MS / 2);

  const listed = await setupMachinesOf(request);

  return await setupsRoute(
    request,
    path,
    listed.map(({ name }) => name),
    {
      copy: async (name, lists) => await copyFor(request, name, lists),
      machines: () => listed,
    }
  );
};

const LISTS = new Map([
  ["access", accessRoute],
  ["agent-tokens", agentTokensRoute],
  ["dotfiles", slowDotfiles],
  ["invites", invitesRoute],
  ["notice-places", noticePlacesRoute],
  ["people", peopleRoute],
  ["setups", slowSetups],
]);

const beforeRole = async (
  request: Request,
  [head, what]: readonly string[]
) => {
  if (head === "invites" && what !== undefined && request.method === "POST") {
    const { login } = userOf(datasetOf(request), USER);

    return await linkRoute(request, what, signedIn ? login : null);
  }

  if (head === "dotfiles" && what === "take") {
    return await takeDotfiles(request);
  }

  if (head === "access" && what === "ask" && signedIn) {
    return await askRoute(request, userOf(datasetOf(request), USER));
  }

  return signedIn && roleIn(request) !== null
    ? null
    : refuse(HTTP_UNAUTHORIZED, "Sign in with GitHub first.");
};

const machinesRoute = async (
  request: Request,
  url: URL,
  { asked, rest }: { readonly asked: string; readonly rest: string[] }
) => {
  const [name = "", what = ""] = rest;

  if (SHOWN_ACTS.has(what) && request.method === "POST") {
    return await shownRoute(request, {
      what,
      demoName: name,
      shownName: decodeURIComponent(asked),
    });
  }

  if (what === "skills" && request.method === "GET") {
    await later();

    return skillsReply(
      request,
      shownNow(request).machines,
      decodeURIComponent(asked)
    );
  }

  if (rest.length > 0) {
    return await machineRoute(request, url, rest);
  }

  const dataset = datasetOf(request);

  const shown = withDatabases(
    dataset,
    withDotfiles(dataset, shownNow(request))
  );

  return Response.json({
    ...shown,
    history: historyFor(shown.history, url),
    enroll: enrolls(request),
    projectTroubles: troublesIn(dataset),
    tunnels: [],
  });
};

const route = async (request: Request) => {
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean).slice(1);
  const dataset = datasetOf(request);
  const [head = "", ...asked] = parts;

  const rest = asked.map((part, index) =>
    index === 0 ? demoNameOf(dataset, decodeURIComponent(part)) : part
  );

  if (head === "login") {
    return loginRoute(request);
  }

  if (head === "auth") {
    return await authRoute(request, rest);
  }

  if (head === "logout") {
    signedIn = false;

    return new Response(null, { status: 204 });
  }

  const stopped = await beforeRole(request, parts);

  if (stopped !== null) {
    return stopped;
  }

  const refused = await notAllowed(request, parts);

  if (refused !== null) {
    return refused;
  }

  const list = LISTS.get(head);

  if (list !== undefined) {
    return await list(request, ...asked);
  }

  if (head === "enroll" && request.method === "POST") {
    return await enroll(request);
  }

  if (head === "cloudflare") {
    return await cloudflareRoute(request);
  }

  const read = READS.get(head);

  if (read !== undefined) {
    return await read(url, dataset);
  }

  if (head === "record") {
    await later(SLOW_MS / 2);

    return recordRoute(request, url, dataset);
  }

  if (head === "month") {
    return Response.json(month());
  }

  if (head === "projects" && process.env.FAKE_HUB_NO_PROJECTS !== "1") {
    return Response.json(projectsIn(dataset));
  }

  if (head === "machines") {
    return await machinesRoute(request, url, { asked: asked[0] ?? "", rest });
  }

  return refuse(HTTP_NOT_FOUND, "Nothing is here.");
};

const { port } = Bun.serve({ fetch: route, hostname: "127.0.0.1", port: PORT });

console.log(`Fake hub on http://127.0.0.1:${port}`);
