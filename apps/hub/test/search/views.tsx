import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import { fleetRuns, inDays } from "@/lib/activity";
import { attention, saidOf, worstOf } from "@/lib/attention";
import { snapshotSchema } from "@/lib/machines";
import type { Snapshot } from "@/lib/machines";
import { hrefOf, MACHINE_TABS, parseRoute } from "@/lib/route";
import { search } from "@/lib/search";
import { SORTS, sortRows, tableRows } from "@/lib/table";

import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { NASTY } from "./command";

// WARNING: a page drawn without a browser takes 1970 for now, so every time here is near it.
const NOW = 0;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const NAMES = [
  "edge-7",
  "EDGE-8",
  "edge-10",
  "mac.home",
  "3",
  "a".repeat(63),
  "a#b/c?d&%41 é",
] as const;

const AGES = [
  0,
  1,
  59_999,
  HOUR,
  DAY,
  29 * DAY,
  400 * DAY,
  -HOUR,
  -DAY,
] as const;

const SIZES = [0, 1, 7, 2 ** 30, 5 * 2 ** 40] as const;
const SHARES = [0, 0.5, 79.6, 95, 99.99, 100, 250] as const;

const WHAT = [
  "apply",
  "install",
  "leave",
  "tunnel",
  "update",
  "later",
] as const;

const STATUS = ["failed", "ok", "paused", "running"] as const;

type Json =
  | boolean
  | number
  | string
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

type ViewStep =
  | {
      readonly about: "machine";
      readonly fields: Readonly<Record<string, Json>>;
      readonly name: string;
    }
  | {
      readonly about: "outage";
      readonly outage: Readonly<Record<string, Json>>;
    }
  | {
      readonly about: "history";
      readonly name: string;
      readonly states: string;
      readonly values: readonly (number | null)[];
    }
  | { readonly about: "looping"; readonly name: string; readonly unit: string }
  | { readonly about: "visit"; readonly address: string };

const timeOf = (random: Random) =>
  new Date(NOW - random.pick(AGES)).toISOString();

const wordOf = (random: Random) =>
  random.chance(0.5)
    ? random.pick(["edge", "Claude Code", "node", "postgresql@16-main.service"])
    : `a${random.pick(NASTY)}b`;

const usageOf = (random: Random) => ({
  total: random.pick(SIZES),
  used: random.pick(SIZES),
});

const runOf = (random: Random) => ({
  endedAt: random.chance(0.4) ? null : timeOf(random),
  id: `19700101T0${random.int(10)}0000000Z-${random.int(100)}`,
  startedAt: timeOf(random),
  status: random.pick(STATUS),
  tail: random.chance(0.5) ? [] : [wordOf(random)],
  what: random.pick(WHAT),
});

const serviceOf = (random: Random) => ({
  active: random.pick(["active", "activating", "failed", "inactive", "later"]),
  cpu: random.chance(0.3) ? null : random.pick(SHARES),
  description: wordOf(random),
  memory: random.chance(0.3) ? null : random.pick(SIZES),
  pid: random.chance(0.3) ? null : random.int(99_999),
  ports: random.chance(0.5) ? [] : [{ port: 443, protocol: "tcp" }],
  restarts: random.int(9),
  since: random.chance(0.3) ? null : timeOf(random),
  sub: random.pick(["auto-restart", "dead", "exited", "failed", "running"]),
  unit: `${wordOf(random)}-${random.int(99)}.service`,
});

const many = <T,>(random: Random, most: number, make: () => T) =>
  Array.from({ length: random.int(most + 1) }, make);

const hostOf = (random: Random) => ({
  disks: many(random, 3, () => ({
    ...usageOf(random),
    device: "/dev/sda1",
    fs: "ext4",
    mount: `/${wordOf(random)}${random.int(99)}`,
  })),
  hardware: { product: null, vendor: random.pick(["DigitalOcean", ""]) },
  ops: ["journal", "restart", "updates", "connections"].filter(() =>
    random.chance(0.6)
  ),
  os: { id: "ubuntu", name: "Ubuntu", version: null },
  ports: many(random, 3, () => ({
    address: random.pick(["0.0.0.0", "::", "127.0.0.1"]),
    port: 1 + random.int(65_535),
    process: random.chance(0.3) ? null : wordOf(random),
    protocol: random.pick(["tcp", "udp"]),
  })),
  processes: many(random, 4, () => ({
    cpu: random.pick(SHARES),
    memory: random.pick(SIZES),
    name: wordOf(random),
    pid: random.int(99_999),
    user: wordOf(random),
  })),
  receivedAt: timeOf(random),
  root: random.chance(0.5),
  services: many(random, 5, () => serviceOf(random)),
  swap: random.chance(0.5) ? null : usageOf(random),
  updates: random.chance(0.3)
    ? null
    : {
        checkedAt: timeOf(random),
        pending: random.int(300),
        rebootRequired: random.chance(0.5),
        security: random.int(3),
      },
});

const factOf = (random: Random) =>
  random.pick<() => Readonly<Record<string, Json>>>([
    () => ({ state: random.pick(["offline", "online", "t3"]) }),
    () => ({ spoke: random.pick(["trusted", "untrusted", null]) }),
    () => ({
      runs: random.chance(0.2) ? null : many(random, 5, () => runOf(random)),
    }),
    () => ({ settingUp: random.chance(0.5) }),
    () => ({ host: hostOf(random) }),
    () => ({ host: hostOf(random) }),
    () => ({ latencyMs: random.pick([null, 0, 0.4, 12.6, 9999]) }),
    () => ({ lastHeard: random.chance(0.3) ? null : timeOf(random) }),
    () => ({
      apps: [
        {
          id: random.pick(["rex", "herdr", "later"]),
          judged: random.chance(0.5),
          running: random.chance(0.5),
          version: random.pick([null, "1.2.3", ""]),
        },
      ],
    }),
    () => ({
      backup: random.pick<Json>([
        { last: "never" },
        { at: timeOf(random), last: "ok" },
        { at: timeOf(random), last: "failed", workedAt: null },
        { at: timeOf(random), last: "failed", workedAt: timeOf(random) },
      ]),
    }),
    () => ({
      chosen: {
        agents: ["claude", "later"],
        apps: ["t3", "herdr"],
        skillRefs: random.pick<Json>([null, ["acme/skills"], [wordOf(random)]]),
        tools: ["go"],
      },
      installed: { agents: [], tools: random.pick<Json>([null, ["go"]]) },
    }),
    () => ({
      vitals: {
        bootedAt: random.chance(0.3) ? null : timeOf(random),
        cores: 1 + random.int(64),
        cpu: random.chance(0.2) ? null : random.pick(SHARES),
        disk: usageOf(random),
        load: random.pick([0, 0.01, 0.94, 1, 640]),
        memory: usageOf(random),
        network: random.chance(0.3)
          ? null
          : { received: random.pick(SIZES), sent: random.pick(SIZES) },
      },
    }),
    () => ({
      tailscale: random.chance(0.2)
        ? null
        : {
            dns: "edge-7.tail1234.ts.net",
            ip: "tailscale-ip-21",
            lastSeen: random.chance(0.3) ? null : timeOf(random),
            online: random.chance(0.5),
            os: random.pick(["linux", "macOS", "plan9", ""]),
          },
    }),
    () => ({
      t3: {
        environmentId: "env-1",
        label: wordOf(random),
        latencyMs: random.pick([null, 0, 41.5]),
        link: random.chance(0.5)
          ? null
          : {
              access: "public",
              expiresAt: timeOf(random),
              status: random.pick(["reachable", "down"]),
              urls: random.pick<Json>([[], ["https://edge-7.example.com"]]),
            },
        url: random.pick([null, "https://edge-7.example.com"]),
        version: random.pick([null, "0.9.2", "1.0.0", "nightly"]),
      },
    }),
    () => ({
      rex: {
        dnsName: random.pick([null, "edge-7-rex.tail1234.ts.net"]),
        sessions: many(random, 2, () => ({
          id: `s-${random.int(9)}`,
          label: random.chance(0.3) ? null : wordOf(random),
          programs: many(random, 3, () => ({
            app: random.pick([null, "claude", "codex"]),
            block: wordOf(random),
            name: wordOf(random),
            status: random.pick(["working", "blocked", "done", "failed", null]),
          })),
        })),
        startedAt: timeOf(random),
        version: "1.0.0",
      },
    }),
    () => ({
      tunnel: {
        url: "https://edge-7.example.com",
      },
    }),
  ])();

const ADDRESSES = [
  "",
  "#/activity",
  "#/activity?show=failed",
  "#/activity?show=setup",
  "#/agents",
  "#/agents?machine=edge-7&status=waiting",
  "#/integrations/later",
  "#/marketplace",
  "#/marketplace/claude",
  "#/marketplace/cloudflare",
  "#/marketplace/installed",
  "#/machines",
  "#/machines?state=look",
  "#/machines/%E0%A4%A",
  "#/machines/ghost/logs?unit=%00",
  "#/topology",
  "#/topology/machine/edge-7",
  "#/topology/project/edge-7/ghost",
  "#/topology/machine/edge-8",
] as const;

const addressOf = (random: Random) =>
  random.chance(0.4)
    ? random.pick(ADDRESSES)
    : hrefOf({
        kind: "machine",
        name: random.pick(NAMES),
        tab: random.pick(MACHINE_TABS),
      });

const step = (random: Random) =>
  random.pick<() => ViewStep>([
    () => ({
      about: "machine",
      fields: factOf(random),
      name: random.pick(["edge-7", random.pick(NAMES)]),
    }),
    () => ({
      about: "machine",
      fields: factOf(random),
      name: random.pick(["edge-7", random.pick(NAMES)]),
    }),
    () => ({
      about: "machine",
      fields: { ...factOf(random), ...factOf(random) },
      name: "edge-7",
    }),
    () => ({
      about: "outage",
      outage: {
        machine: random.pick(NAMES),
        since: timeOf(random),
        until: random.chance(0.4) ? null : timeOf(random),
      },
    }),
    () => ({
      about: "history",
      name: random.pick(["edge-7", random.pick(NAMES)]),
      states: Array.from({ length: random.int(200) }, () =>
        random.pick(["1", "1", "0", " ", "2"])
      ).join(""),
      values: many(random, 200, () =>
        random.chance(0.2) ? null : random.pick(SHARES)
      ),
    }),
    () => ({
      about: "looping",
      name: random.pick(NAMES),
      unit: `${wordOf(random)}.service`,
    }),
    () => ({ about: "visit", address: addressOf(random) }),
  ])();

const BARE = {
  apps: [],
  here: false,
  kind: "vm",
  spoke: "trusted",
  state: "online",
  t3: null,
  tailscale: null,
};

const snapshotOf = (steps: readonly ViewStep[]) => {
  const machines = new Map<string, Readonly<Record<string, Json>>>([
    ["edge-7", { ...BARE, name: "edge-7" }],
  ]);

  const outages: Json[] = [];
  const latency: Record<string, Json> = {};
  const states: Record<string, Json> = {};
  const vitals: Record<string, Json> = {};
  const looping: Record<string, Json> = {};

  for (const each of steps) {
    if (each.about === "machine") {
      const { fields, name } = each;
      machines.set(name, {
        ...(machines.get(name) ?? { ...BARE, name }),
        ...fields,
      });
    } else if (each.about === "outage") {
      outages.push(each.outage);
    } else if (each.about === "looping") {
      looping[each.name] = [each.unit];
    } else if (each.about === "history") {
      const { name, values } = each;
      latency[name] = values;
      states[name] = each.states;
      vitals[name] = {
        cpu: values,
        disk: values,
        load: values,
        memory: values,
        network: values,
      };
    }
  }

  return snapshotSchema.parse({
    enroll: true,
    generatedAt: new Date(NOW - MINUTE).toISOString(),
    history: {
      sampleSeconds: 60,
      startedAt: new Date(NOW - DAY).toISOString(),
      latency,
      states,
      vitals,
    },
    key: "pub-key-123",
    latest: { t3: "1.0.0", t3os: null },
    machines: [...machines.values()],
    tailscale: true,
    watched: { "edge-7": new Date(NOW - 40 * DAY).toISOString() },
    looping,
    outages,
  });
};

const NONSENSE = /\bNaN|Infinity|undefined|\[object |Invalid Date/u;
const LINK = /\s(?:href|src)="(?<to>[^"]*)"/gu;
const SAFE_LINK = /^(?:#|\/|https?:\/\/|data:image\/|mailto:)/u;

const brokenPage = (snapshot: Snapshot, address: string) => {
  const html = renderToStaticMarkup(
    <HubPage
      route={parseRoute(address)}
      snapshot={snapshot}
      status="signed-in"
    />
  );

  const nonsense = NONSENSE.exec(html);

  if (nonsense !== null) {
    return `the page says ${nonsense[0]}`;
  }

  for (const { groups } of html.matchAll(LINK)) {
    const to = (groups?.to ?? "").replaceAll("&amp;", "&");

    if (to !== "" && !SAFE_LINK.test(to)) {
      return "a link from a machine runs code in the page";
    }

    if (to.startsWith("#/") && hrefOf(parseRoute(to)) !== to) {
      return "a link leads somewhere else than it says";
    }
  }

  return null;
};

const RANK = { info: 2, urgent: 0, warning: 1 };

const sameOrder = (one: readonly string[], other: readonly string[]) =>
  one.join("\n") === other.join("\n");

const brokenLists = (snapshot: Snapshot) => {
  const { machines } = snapshot;
  const turned = { ...snapshot, machines: machines.toReversed() };
  const items = attention(snapshot, NOW);

  if (
    items.some(
      ({ severity }, at) =>
        RANK[severity] < RANK[items[at - 1]?.severity ?? "urgent"]
    )
  ) {
    return "a lesser trouble comes before a worse one";
  }

  const said = (all: Snapshot) =>
    attention(all, NOW).map(
      (item) => `${item.machine} ${saidOf(item).sentence}`
    );

  if (!sameOrder(said(snapshot), said(turned))) {
    return "Needs attention changes order though nothing changed";
  }

  if (
    machines.some(
      ({ name }) =>
        items.some(({ machine }) => machine === name) !==
        worstOf(items).has(name)
    )
  ) {
    return "a machine with trouble has no mark";
  }

  const rows = tableRows(snapshot, NOW);

  for (const { key } of SORTS) {
    for (const direction of ["ascending", "descending"] as const) {
      const names = (from: typeof rows) =>
        sortRows(from, { direction, key }).map(({ machine }) => machine.name);

      if (!sameOrder(names(rows), names(rows.toReversed()))) {
        return "the machine table changes order though nothing changed";
      }
    }
  }

  const runs = fleetRuns(snapshot);

  const kept = inDays(runs, ({ run }) => run.startedAt, NOW).flatMap(
    (day) => day.rows
  );

  if (kept.length !== runs.length) {
    return "a run is in no day of Activity";
  }

  return machines.every(({ name }) => {
    const [first] = search({ machines }, name, NOW).groups;

    const to = first?.hits[0]?.to;

    return (
      to?.kind === "machine" && to.name.toLowerCase() === name.toLowerCase()
    );
  })
    ? null
    : "Enter does not open the machine whose name was typed";
};

const brokenBy = (steps: readonly ViewStep[]) => {
  const snapshot = snapshotOf(steps);

  try {
    for (const each of steps) {
      const why =
        each.about === "visit" ? brokenPage(snapshot, each.address) : null;

      if (why !== null) {
        return why;
      }
    }

    return brokenLists(snapshot);
  } catch (error) {
    return `a page does not draw: ${error instanceof Error ? error.message : String(error)}`;
  }
};

/**
 * Every page of the hub, drawn from what a hub may send of machines that are new, old, full, empty,
 * offline, ahead of time, or named like nothing else. Whatever it sends: each page draws, says
 * nothing that is no word or number, and links only where it says; and the same list in another
 * order reads the same, worst trouble first, with every machine and run in it.
 */
export const views: Search<ViewStep> = {
  steps: (random) => [
    ...Array.from({ length: 2 + random.int(12) }, () => step(random)),
    { about: "visit", address: addressOf(random) },
  ],
  broken: async (steps) => await Promise.resolve(brokenBy(steps)),
};
