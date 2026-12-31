import { copyFleet, joinedCopy, toolsOf } from "./copies";
import type { FakeMachine, Snapshot } from "./fake-hub";
import { busyFrom, crowdFrom, quietFrom } from "./fleets";
import { NO_AGENTS, worstAgents } from "./other-agents";
import { setupFleet } from "./setup-fleets";
import { WORST_SKILLS } from "./skills-lists";
import type { FakeWork } from "./t3-work";
import { oneUser, worstUsers } from "./users";
import { YOURS, yoursFrom } from "./yours";

/**
 * The fake hub's other datasets, which the page's dev-only switch picks with the `devbox-data`
 * cookie: the demo as it is, the worst a real fleet sends, no machine at all, one machine with
 * every count at one, four with no project and two of them without devboxd, two servers with no
 * project beside a laptop and a desktop, a fleet of 240, one to copy a setup in, twelve machines with
 * sixty agents, one with two hundred, and two with none. Then five for the setups: one machine
 * alone, four that share nothing yet, four that share one, twelve that share a big one, and one of
 * each kind that takes nothing from this hub. Each is made from the demo's snapshot at the same
 * boundary the page reads, so nothing in the page knows which it got.
 */
export const DATASETS = [
  "demo",
  "worst",
  "empty",
  "one",
  "few",
  "yours",
  "many",
  "copies",
  "busy",
  "crowd",
  "quiet",
  "alone",
  "apart",
  "together",
  "dozen",
  "folders",
  "odd",
] as const;

export type Dataset = (typeof DATASETS)[number];

const COOKIE = /(?:^|;\s*)devbox-data=(?<data>[a-z]+)/u;

export const datasetOf = (request: Request) => {
  const asked = COOKIE.exec(request.headers.get("cookie") ?? "")?.groups?.data;

  return DATASETS.find((each) => each === asked) ?? "demo";
};

/** An address as long as some companies give out. */
export const LONG_EMAIL =
  "aleksandra.wisniewska-kowalczyk+devbox-staging-eu-west-1@customer-onboarding.northwind-industries-holdings.example.com";

interface User {
  id: string;
  image: string | null;
  login: string;
  name: string;
}

const WORST_USER: User = {
  id: "4242",
  image: "https://avatars.example.test/u/4242?v=4",
  login: "aleksandra-wisniewska-kowalczyk-dev-ops",
  name: "Aleksandra Wiśniewska-Kowalczyk",
};

const ONE_USER: User = { id: "7", image: null, login: "jo", name: "" };

export const userOf = (dataset: Dataset, user: User) => {
  if (dataset === "worst") {
    return WORST_USER;
  }

  return dataset === "one" ? ONE_USER : user;
};

const LONG_NAME =
  "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-0001.corp";

const WORST_NAMES = new Map([
  ["edge-7", LONG_NAME],
  ["build-2", "j"],
  ["core-4", LONG_NAME.replace("0001", "0002")],
  ["desk-9", "Aleksandra’s MacBook Pro (2)"],
  ["lab-3", "staging-db-replica-ap-southeast-1c"],
  ["win-1", "ห้องประชุมชั้น-3"],
]);

const CALLED = new Map<Dataset, ReadonlyMap<string, string>>([
  ["worst", WORST_NAMES],
  ["yours", YOURS],
]);

/** What the worst case calls the demo's machine `name`. */
export const worstNameOf = (name: string) => WORST_NAMES.get(name) ?? name;

/** The name the demo knows a machine by, for an address another dataset wrote. */
export const demoNameOf = (dataset: Dataset, name: string) => {
  if (setupFleet(dataset) !== null) {
    return `${dataset}/${name}`;
  }

  const names = CALLED.get(dataset) ?? [];

  for (const [demo, called] of names) {
    if (called === name) {
      return demo;
    }
  }

  return name;
};

/** What `dataset` calls the demo's machine `name`. */
export const calledIn = (dataset: Dataset, name: string) =>
  CALLED.get(dataset)?.get(name) ?? name;

type History = Snapshot["history"];

const rekeyed = <Value>(
  record: Readonly<Record<string, Value>>,
  nameOf: (name: string) => readonly string[]
) =>
  Object.fromEntries(
    Object.entries(record).flatMap(([name, value]) =>
      nameOf(name).map((to) => [to, value] as const)
    )
  );

const renamed = (
  snapshot: Snapshot,
  nameOf: (name: string) => readonly string[],
  machines: readonly FakeMachine[]
) => {
  const history: History = {
    ...snapshot.history,
    latency: rekeyed(snapshot.history.latency, nameOf),
    states: rekeyed(snapshot.history.states, nameOf),
    vitals: rekeyed(snapshot.history.vitals, nameOf),
  };

  return {
    ...snapshot,
    backupTroubles: rekeyed(snapshot.backupTroubles, nameOf),
    history,
    looping: rekeyed(snapshot.looping, nameOf),
    machines: machines.flatMap((machine) =>
      nameOf(machine.name).map((name) => ({ ...machine, name }))
    ),
    outages: snapshot.outages.flatMap((outage) =>
      nameOf(outage.machine).map((machine) => ({ ...outage, machine }))
    ),
    watched: rekeyed(snapshot.watched, nameOf),
  } satisfies Snapshot;
};

const LONG_UNIT =
  "systemd-networkd-wait-online@enp0s31f6-uplink-bond0.vlan1284.service";

const LONG_BLOCK =
  "Wants to run bunx prisma migrate deploy --schema ./packages/database/prisma/schema.prisma && bun run seed:production";

const LONG_SKILL =
  "vercel-labs/agent-skills-for-enterprise-monorepos@react-native-performance-optimization";

const LONG_TOOLS = toolsOf(
  "iam-policy-json-to-terraform",
  "amazon-ecr-credential-helper",
  "grafana-kubernetes-plugin",
  ...Array.from({ length: 24 }, (_, at) => `by-hand-tool-${at + 1}`)
);

const HOUR_MS = 60 * 60 * 1000;

const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * HOUR_MS).toISOString();

const LONG_DETAIL =
  "/srv/registry.example.com/overlay-images has 1% of its 8,000 GB left, /var/lib/containers has 2%, /dev/mapper/ubuntu--vg-ubuntu--lv--containers--overlay-images-of-every-build has 3%, and 12 more";

const worstDoctor = {
  checkedAt: hoursAgo(9 * 24),
  failed: Array.from({ length: 48 }, (_, at) => ({
    check:
      at === 0
        ? "limits.disk"
        : `a-part-this-page-does-not-know.${"check-".repeat(8)}${at}`,
    detail: at < 12 ? LONG_DETAIL : "",
    status: at < 20 ? "FAIL" : "WARN",
  })),
} satisfies FakeMachine["doctor"];

type Port = NonNullable<NonNullable<FakeMachine["host"]>["ports"]>[number];

const RUNNER_UNIT =
  "actions.runner.northwind-industries-holdings-customer-onboarding-platform.ci-runner-prod-eu-west-1-arm64.service";

const LONG_MOUNT =
  "/var/lib/kubelet/pods/3f1c9a52-7d1e-4c0b-9a55-0f6f0c1b2d3e/volumes/kubernetes.io~csi/pvc-8d2e4b7a-1c33-4f0e-9a71-5b6c7d8e9f01/mount";

const MOST_SERVICES = 200;
const MOST_PORTS = 300;
const FIRST_PORT = 20_000;

const manyPorts = (ports: readonly Port[]) => {
  const [like] = ports;

  return like === undefined
    ? []
    : [
        ...ports,
        ...Array.from({ length: MOST_PORTS - ports.length }, (_, index) => ({
          ...like,
          port: FIRST_PORT + index,
        })),
      ];
};

const worstHost = (host: NonNullable<FakeMachine["host"]>) => ({
  ...host,
  disks: [
    ...(host.disks ?? []),
    {
      device: "tmpfs",
      fs: "tmpfs",
      mount: LONG_MOUNT,
      total: 64e9,
      used: 64e9,
    },
    {
      device: "/dev/mapper/ubuntu--vg-ubuntu--lv--containers--overlay",
      fs: "btrfs",
      mount: "/var/lib/containers/storage/overlay-images/registry.example.com",
      total: 8e12,
      used: 7.99e12,
    },
  ],
  services: [
    {
      active: "failed",
      description:
        "Wait for Network to be Configured on the uplink bond and its tagged VLAN",
      restarts: 1284,
      since: null,
      sub: "failed",
      unit: LONG_UNIT,
    },
    {
      active: "active",
      description: "GitHub Actions Runner",
      restarts: 1,
      since: hoursAgo(0.01),
      sub: "running",
      unit: RUNNER_UNIT,
    },
    ...(host.services ?? []),
    ...Array.from({ length: MOST_SERVICES }, (_, index) => ({
      active: "active",
      description: `Invoice worker ${index + 1}`,
      restarts: 0,
      since: hoursAgo(index),
      sub: "running",
      unit: `invoice-worker@${index + 1}.service`,
    })),
  ].slice(0, MOST_SERVICES),
  ports: manyPorts(host.ports ?? []),
  updates:
    host.updates === null || host.updates === undefined
      ? host.updates
      : { ...host.updates, pending: 1284, security: 1 },
});

const LONG_TITLE =
  "ย้ายฐานข้อมูลของทีม billing-reconciliation ไปที่ PostgreSQL 18 without downtime 🚚, then the rest";

const worstWork = ({ counts, threads }: FakeWork) =>
  ({
    counts: { ...counts, idle: 1284 },
    threads: threads.map((thread, index) => ({
      ...thread,
      project: "enterprise-monorepo-for-billing-reconciliation",
      pullRequest:
        thread.pullRequest === null
          ? null
          : { ...thread.pullRequest, number: 128_400 },
      title: index % 2 === 0 ? LONG_TITLE : "x",
    })),
  }) satisfies FakeWork;

const LONG_WHY =
  "unable to save snapshot: client.PutObject: XMinioStorageFull:storage_backend_has_reached_its_minimum_free_drive_threshold_please_delete_a_few_objects_to_proceed";

const worstBackups = ({ backupSetup }: FakeMachine) =>
  backupSetup === undefined
    ? {}
    : {
        backup: {
          at: hoursAgo(6),
          last: "failed",
          workedAt: hoursAgo(9000),
        } as const,
        backupSetup: {
          ...backupSetup,
          place: "other",
          snapshots: backupSetup.snapshots.map((each) => ({
            ...each,
            at: hoursAgo(9000),
            bytes: 1.284e12,
          })),
          why: LONG_WHY,
        },
      };

const worstSkills = {
  broken: 128,
  count: 12_840,
  repos: 1284,
  rev: WORST_SKILLS.rev,
  unlisted: 28,
  unread: 12,
  unseen: {
    claudeAgent_1: 12_840,
    claudeAgent_2: 9999,
    claudeAgent_7: 12_839,
    ["homewithoutaname".repeat(4)]: 12_000,
  },
  unsourced: 11_556,
} satisfies FakeMachine["skills"];

const worstEdge = (machine: FakeMachine) =>
  ({
    ...machine,
    ...worstBackups(machine),
    accounts: machine.accounts?.map((account, index) =>
      index === 0
        ? {
            ...account,
            name: "Aleksandra’s account for the billing team",
            limits: account.limits.map((limit, at) =>
              at === 0
                ? { ...limit, label: "Weekly, the largest model only" }
                : { ...limit, usedPercent: 128.4 }
            ),
            plan: "Claude Max 20x, billed to the platform team",
          }
        : {
            ...account,
            name:
              account.signedIn === false
                ? "Aleksandra’s account for on-call and incident work"
                : account.name,
          }
    ),
    chosen:
      machine.chosen === null
        ? null
        : {
            ...machine.chosen,
            skillRefs: [...(machine.chosen.skillRefs ?? []), LONG_SKILL],
            tools: [...machine.chosen.tools, ...LONG_TOOLS],
          },
    devbox: { commit: "ac202d2", version: "0.1.0-nightly.20261214" },
    doctor: worstDoctor,
    host: machine.host === undefined ? machine.host : worstHost(machine.host),
    installed:
      machine.installed === null
        ? null
        : {
            ...machine.installed,
            tools: [...(machine.installed.tools ?? []), ...LONG_TOOLS],
          },
    latencyMs: 1284,
    otherAgents:
      machine.otherAgents === undefined
        ? undefined
        : worstAgents(machine.otherAgents, {
            block: LONG_BLOCK,
            title: LONG_TITLE,
          }),
    rex:
      machine.rex === null
        ? null
        : {
            ...machine.rex,
            sessions: [
              {
                id: "s1",
                label:
                  "Q3 Board Deck — FINAL (revised) v12 [approved by legal]",
                programs: [
                  { app: "claude", name: "claude", status: "working" },
                  {
                    app: "codex",
                    block: LONG_BLOCK,
                    name: "codex",
                    status: "blocked",
                  },
                ],
              },
            ],
          },
    skills: worstSkills,
    t3:
      machine.t3 === null
        ? null
        : {
            ...machine.t3,
            label: LONG_NAME,
            version: "0.0.30-nightly.20261214",
          },
    t3Work:
      machine.t3Work === undefined ? machine.t3Work : worstWork(machine.t3Work),
    tailscale:
      machine.tailscale === null
        ? null
        : { ...machine.tailscale, dns: `${LONG_NAME}.tail1234.ts.net` },
    units: [
      { active: "failed", restarts: 1284, unit: LONG_UNIT },
      ...(machine.units ?? []),
    ],
    users: worstUsers(Date.now()),
    vitals:
      machine.vitals === null
        ? null
        : {
            ...machine.vitals,
            cores: 1,
            cpu: 100,
            disk: { total: 500e9, used: 499.6e9 },
            load: 5.85,
            memory: { total: 32e9, used: 31.9e9 },
            network: { received: 1.284e9, sent: 0 },
          },
  }) satisfies FakeMachine;

const bare = ({
  accounts: _accounts,
  backupSetup: _backups,
  host: _sent,
  otherAgents: _agents,
  skills: _skills,
  t3Work: _threads,
  users: _users,
  ...machine
}: FakeMachine) =>
  ({
    ...machine,
    apps: [],
    backup: null,
    chosen: null,
    devbox: null,
    installed: null,
    rex: null,
    runs: null,
    t3: null,
    tailscale: null,
    units: null,
    vitals: null,
  }) satisfies FakeMachine;

const LONG_LATEST = "0.1.18-nightly.20261223.6656";

const ranBefore = (what: string, hours: number) => {
  const at = hoursAgo(hours);

  return {
    endedAt: at,
    id: `${at.replaceAll(/[-:.]/gu, "")}-${what}`,
    startedAt: at,
    status: "ok",
    tail: [],
    what,
  };
};

const overloaded = ({ host: _sent, ...machine }: FakeMachine) =>
  ({
    ...machine,
    runs: [ranBefore("update", 47)],
    t3: {
      environmentId: "env-node-8",
      label: "node-8",
      latencyMs: 27,
      link: null,
      url: "https://node-8.tail1234.ts.net",
      version: "0.1.17-nightly.20261220.6601",
    },
    vitals: machine.vitals === null ? null : { ...machine.vitals, load: 3.82 },
  }) satisfies FakeMachine;

const isUp = ({ active }: { active: string }) => active !== "failed";

const rebooting = (machine: FakeMachine) =>
  ({
    ...machine,
    backup: null,
    host:
      machine.host === null || machine.host === undefined
        ? machine.host
        : {
            ...machine.host,
            services: (machine.host.services ?? []).filter(isUp),
          },
    spoke: "trusted",
    units: (machine.units ?? []).filter(isUp),
  }) satisfies FakeMachine;

const reportsTooLong = (machine: FakeMachine) => {
  const { host } = machine;

  return host === undefined
    ? machine
    : ({
        ...machine,
        host: {
          ...host,
          receivedAt: hoursAgo(3),
          services: host.services.filter(isUp),
          updates:
            host.updates === null
              ? null
              : { ...host.updates, rebootRequired: false },
        },
        hostPassedOver: hoursAgo(3 - 1 / 60),
      } satisfies FakeMachine);
};

const WORST_MACHINES = new Map<string, (machine: FakeMachine) => FakeMachine>([
  ["build-2", bare],
  ["core-4", rebooting],
  ["edge-7", worstEdge],
  ["mini-5", (machine) => ({ ...machine, runs: [ranBefore("apply", 9 * 24)] })],
  ["node-11", reportsTooLong],
  ["node-8", overloaded],
]);

const sampledAs = (history: History, name: string, like: string) => {
  const day = history.vitals[like];

  return day === undefined
    ? history
    : { ...history, vitals: { ...history.vitals, [name]: day } };
};

const worst = (snapshot: Snapshot) =>
  renamed(
    {
      ...snapshot,
      history: sampledAs(snapshot.history, "core-4", "edge-7"),
      latest: { t3: LONG_LATEST, t3os: "9999.9999.9999" },
      outages: [
        ...snapshot.outages,
        {
          machine: "core-4",
          since: hoursAgo(12 * 24 + 1),
          until: hoursAgo(12 * 24),
        },
      ],
    },
    (name) => [worstNameOf(name)],
    snapshot.machines.map(
      (machine) => WORST_MACHINES.get(machine.name)?.(machine) ?? machine
    )
  );

const kept = (snapshot: Snapshot, names: ReadonlySet<string>) =>
  renamed(
    snapshot,
    (name) => (names.has(name) ? [name] : []),
    snapshot.machines
  );

const oneHost = (host: NonNullable<FakeMachine["host"]>) => ({
  ...host,
  services: (host.services ?? []).slice(0, 1),
  updates:
    host.updates === null || host.updates === undefined
      ? host.updates
      : { ...host.updates, pending: 1, security: 1 },
});

const oneThread = ({ threads }: FakeWork) =>
  ({
    counts: { failed: 0, idle: 0, running: 0, waiting: 1 },
    threads: threads.slice(0, 1),
  }) satisfies FakeWork;

const one = (snapshot: Snapshot) => {
  const single = kept(snapshot, new Set(["edge-7"]));

  return {
    ...single,
    machines: single.machines.map(
      (machine) =>
        ({
          ...machine,
          accounts: machine.accounts?.slice(0, 1),
          host:
            machine.host === undefined ? machine.host : oneHost(machine.host),
          otherAgents: NO_AGENTS,
          rex:
            machine.rex === null
              ? null
              : {
                  ...machine.rex,
                  sessions: machine.rex.sessions
                    .slice(0, 1)
                    .map((each) => ({ ...each, programs: [] })),
                },
          t3Work:
            machine.t3Work === undefined
              ? machine.t3Work
              : oneThread(machine.t3Work),
          units: (machine.units ?? []).slice(0, 1),
          users: oneUser(Date.now()),
          vitals:
            machine.vitals === null ? null : { ...machine.vitals, cores: 1 },
        }) satisfies FakeMachine
    ),
  } satisfies Snapshot;
};

const FEW = new Set(["edge-7", "node-9", "build-2", "desk-9"]);

const few = (snapshot: Snapshot) => {
  const four = kept(snapshot, FEW);

  return {
    ...four,
    backupTroubles: {},
    machines: four.machines.map((machine) =>
      machine.name === "node-9"
        ? { ...machine, tunnel: { url: "https://node-9.example.net" } }
        : machine
    ),
  } satisfies Snapshot;
};

const madeFrom = (
  snapshot: Snapshot,
  fleet: (from: FakeMachine) => FakeMachine[]
) => {
  const from = snapshot.machines.find(({ name }) => name === "edge-7");

  return {
    ...kept(snapshot, new Set()),
    machines: from === undefined ? [] : fleet(from),
  } satisfies Snapshot;
};

const yours = (snapshot: Snapshot) => {
  const from = snapshot.machines.find(({ name }) => name === "edge-7");

  const servers = renamed(
    snapshot,
    (name) => [YOURS.get(name)].filter((each) => each !== undefined),
    snapshot.machines
  );

  return {
    ...servers,
    backupTroubles: {},
    looping: {},
    machines: from === undefined ? [] : yoursFrom(from),
    outages: [],
  } satisfies Snapshot;
};

const DEMO_NAMES = [
  "edge-7",
  "build-2",
  "lab-3",
  "node-8",
  "node-9",
  "node-10",
  "node-11",
  "node-12",
  "box-6",
  "desk-9",
  "win-1",
  "core-4",
  "mini-5",
];

const FLEET = 240;

const everyDay = <Day extends object>(
  days: Readonly<Record<string, Day>>,
  machines: readonly FakeMachine[]
) => {
  const full = Object.values(days).filter((day) => Object.keys(day).length > 0);

  return Object.fromEntries(
    machines.flatMap(({ name }, index) => {
      const own = days[name];
      const like = full[index % full.length];

      const day =
        own === undefined || Object.keys(own).length === 0 ? like : own;

      return day === undefined ? [] : [[name, day] as const];
    })
  );
};

const many = (snapshot: Snapshot) => {
  const demo = snapshot.machines.map(({ name }) => name);
  const copies = new Map<string, string[]>();

  for (let index = 0; index < FLEET; index += 1) {
    const from = demo[index % demo.length];

    if (from !== undefined) {
      copies.set(from, [
        ...(copies.get(from) ?? []),
        `node-${String(index + 1).padStart(3, "0")}`,
      ]);
    }
  }

  const fleet = renamed(
    snapshot,
    (name) => copies.get(name) ?? [],
    snapshot.machines.map((machine) => ({ ...machine, here: false }))
  );

  return {
    ...fleet,
    history: {
      ...fleet.history,
      latency: everyDay(fleet.history.latency, fleet.machines),
      vitals: everyDay(fleet.history.vitals, fleet.machines),
    },
  } satisfies Snapshot;
};

const ofSetups = (snapshot: Snapshot, machines: readonly FakeMachine[]) => {
  const demo = new Set(DEMO_NAMES);

  return {
    ...kept(snapshot, new Set()),
    machines: [
      ...machines,
      ...snapshot.machines.flatMap(({ name }) =>
        demo.has(name) || machines.some((each) => each.name === name)
          ? []
          : [joinedCopy(name)]
      ),
    ],
  } satisfies Snapshot;
};

const copies = (snapshot: Snapshot) => {
  const demo = new Set(DEMO_NAMES);

  return {
    ...kept(snapshot, new Set()),
    machines: [
      ...copyFleet(),
      ...snapshot.machines.flatMap(({ name }) =>
        demo.has(name) ? [] : [joinedCopy(name)]
      ),
    ],
  } satisfies Snapshot;
};

/** The snapshot `dataset` shows, made from the demo's. */
export const snapshotIn = (dataset: Dataset, snapshot: Snapshot) => {
  switch (dataset) {
    case "worst": {
      return worst(snapshot);
    }

    case "empty": {
      return kept(snapshot, new Set());
    }

    case "one": {
      return one(snapshot);
    }

    case "few": {
      return few(snapshot);
    }

    case "yours": {
      return yours(snapshot);
    }

    case "many": {
      return many(snapshot);
    }

    case "copies": {
      return copies(snapshot);
    }

    case "busy": {
      return madeFrom(snapshot, busyFrom);
    }

    case "crowd": {
      return madeFrom(snapshot, crowdFrom);
    }

    case "quiet": {
      return madeFrom(snapshot, quietFrom);
    }

    case "demo": {
      return snapshot;
    }

    case "alone":
    case "apart":
    case "dozen":
    case "folders":
    case "odd":
    case "together": {
      return ofSetups(snapshot, setupFleet(dataset) ?? []);
    }

    default: {
      return dataset satisfies never;
    }
  }
};
