import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import { snapshotSchema } from "@/lib/machines";
import type { Database } from "@/lib/machines";
import { RoleContext } from "@/lib/my-role";
import type { Project } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { ROLES } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { parseRoute } from "@/lib/route";

import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import {
  database,
  databaseMachine,
  failedAt,
  goingAt,
} from "../support/databases";
import { elementsOf, textOf } from "../support/markup";
import { project, release } from "../support/projects";

// WARNING: a page drawn without a browser takes 1970 for now, so every time here is near it.
const NOW = "1970-01-01T00:00:00Z";
const EARLIER = "1969-12-20T00:00:00Z";
const ON = ["edge-7", "edge-8", "mac.home"] as const;
const NAMES = ["shop", "blog", "docs"] as const;

type MachineName = (typeof ON)[number];

type FleetStep =
  | {
      readonly about: "database";
      readonly name: string;
      readonly on: MachineName;
      readonly over: Partial<Database>;
    }
  | {
      readonly about: "machine";
      readonly facts: object;
      readonly on: MachineName;
    }
  | {
      readonly about: "project";
      readonly name: string;
      readonly on: MachineName;
      readonly over: Partial<Project>;
    }
  | { readonly about: "read"; readonly phase: ProjectsState["phase"] }
  | { readonly about: "role"; readonly role: Role }
  | {
      readonly about: "trouble";
      readonly on: MachineName;
      readonly trouble: object;
    }
  | { readonly about: "visit"; readonly page: string };

const LIST_PAGES = [
  "#/",
  "#/look",
  "#/machines",
  "#/agents",
  "#/projects",
  "#/databases",
  "#/releases",
  "#/domains",
  "#/backups",
  "#/topology",
  "#/integrations",
] as const;

const pageOf = (random: Random) =>
  random.pick([...LIST_PAGES, ...ON.map((name) => `#/machines/${name}`)]);

const HOST_OPS = [
  "backup-database",
  "backup-project",
  "database",
  "deploy",
  "journal",
  "project",
  "project-log",
  "project-secret",
  "reboot",
  "remove-database",
  "remove-project",
  "restart",
  "updates",
] as const;

const agentOf = (random: Random) => ({
  app: random.pick(["claude", "codex"]),
  block: `b${random.int(99)}`,
  name: random.pick(["fix the tests", "docs"]),
  status: random.pick(["blocked", "done", "failed", "working"]),
});

const factsOf = (random: Random) =>
  random.pick<() => object>([
    () => ({ state: random.pick(["offline", "online"]) }),
    () => ({
      backup: random.pick<object>([
        { last: "never" },
        { at: EARLIER, last: "ok" },
        { at: EARLIER, last: "failed", workedAt: null },
      ]),
    }),
    () => ({
      runs: [
        {
          endedAt: EARLIER,
          id: `run-${random.int(9)}`,
          startedAt: EARLIER,
          status: random.pick(["failed", "ok"]),
          tail: ["It said this."],
          what: random.pick(["apply", "update"]),
        },
      ],
    }),
    () => ({
      rex: {
        dnsName: null,
        sessions: [
          {
            id: "s-1",
            label: "work",
            programs: Array.from({ length: random.int(4) }, () =>
              agentOf(random)
            ),
          },
        ],
        startedAt: EARLIER,
        version: "1.0.0",
      },
    }),
    () => ({
      vitals: {
        bootedAt: EARLIER,
        cores: 4,
        cpu: random.pick([1, 99]),
        disk: { total: 100, used: random.pick([10, 86, 99]) },
        load: random.pick([0, 40]),
        memory: { total: 100, used: random.pick([10, 99]) },
        network: null,
      },
    }),
    () => ({
      spoke: null,
      tailscale: {
        dns: "edge-7.tail1234.ts.net",
        ip: "made-up",
        lastSeen: EARLIER,
        online: random.chance(0.5),
        os: "linux",
      },
    }),
  ])();

const RELEASES = [
  { deployment: { kept: null, live: null, next: null }, releases: [] },
  {
    deployment: { kept: null, live: "1", next: null },
    releases: [release("1")],
  },
  {
    deployment: { kept: "1", live: "2", next: "3" },
    releases: [
      release("3", { endedAt: null, outcome: "deploying", step: "build" }),
      release("2"),
      release("1"),
    ],
  },
  {
    deployment: { kept: null, live: "1", next: null },
    releases: [
      release("2", { outcome: "failed", step: "check", why: "It said no." }),
      release("1"),
    ],
  },
  {
    deployment: { kept: null, live: null, next: null },
    releases: [release("1", { outcome: "failed", step: "source" })],
  },
] as const satisfies readonly Partial<Project>[];

const projectOver = (random: Random) =>
  ({
    ...random.pick<(typeof RELEASES)[number]>(RELEASES),
    backup: random.pick<Project["backup"]>([
      null,
      { last: { last: "never" }, running: false },
      { last: { at: EARLIER, last: "failed", workedAt: null }, running: false },
    ]),
    data: random.pick([[], [{ path: "/data", volume: "made-up" }]]),
    domains: random.pick([
      [],
      [{ certificate: "valid", name: "shop.example.com" }],
      [
        { certificate: "waiting", name: "a.example.com" },
        { certificate: "valid", name: "b.example.com" },
      ],
    ]),
    online: random.chance(0.8),
    running: random.pick([true, true, false]),
    watch: random.pick<Project["watch"]>([
      null,
      { days: [], since: EARLIER, up: true, why: null },
      { days: [], since: EARLIER, up: false, why: "It says no." },
    ]),
  }) satisfies Partial<Project>;

const troubleOf = (random: Random) =>
  random.pick<object>([
    { trouble: "backup", at: EARLIER, workedAt: null },
    { since: EARLIER, trouble: "down", why: "It says no." },
    { live: null, release: "4", trouble: "failed" },
    { trouble: "stale", workedAt: EARLIER },
  ]);

const stepOf = (random: Random) =>
  random.pick<() => FleetStep>([
    () => ({
      about: "machine",
      facts: factsOf(random),
      on: random.pick(ON),
    }),
    () => ({
      about: "machine",
      facts: factsOf(random),
      on: random.pick(ON),
    }),
    () => ({
      about: "project",
      name: random.pick(NAMES),
      on: random.pick(ON),
      over: projectOver(random),
    }),
    () => ({
      about: "project",
      name: random.pick(NAMES),
      on: random.pick(ON),
      over: projectOver(random),
    }),
    () => ({
      about: "database",
      name: random.pick(["shop-db", "blog-db"]),
      on: random.pick(ON),
      over: random.pick<Partial<Database>>([
        {},
        {
          projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
        },
        { running: false },
        { last: failedAt("start", "It says no.") },
        { last: failedAt("restore", "It says no."), running: false },
        { last: goingAt("start") },
        {
          backup: {
            dumps: [],
            last: { at: EARLIER, last: "failed", workedAt: null },
            running: false,
          },
        },
      ]),
    }),
    () => ({
      about: "trouble",
      on: random.pick(ON),
      trouble: { ...troubleOf(random), project: random.pick(NAMES) },
    }),
    () => ({ about: "role", role: random.pick(ROLES) }),
    () => ({ about: "read", phase: random.pick(["asking", "failed"]) }),
    () => ({ about: "visit", page: pageOf(random) }),
  ])();

const fleetOf = (steps: readonly FleetStep[]) => {
  const facts = new Map<MachineName, object>([["edge-7", {}]]);
  const databases = new Map<string, readonly [MachineName, Database]>();
  const projects = new Map<string, Project>();
  const troubles = new Map<MachineName, readonly object[]>();
  let role: Role = "owner";
  let phase: ProjectsState["phase"] = "ready";

  for (const step of steps) {
    if (step.about === "machine") {
      facts.set(step.on, { ...facts.get(step.on), ...step.facts });
    } else if (step.about === "database") {
      facts.set(step.on, facts.get(step.on) ?? {});
      databases.set(`${step.on} ${step.name}`, [
        step.on,
        database(step.name, step.over),
      ]);
    } else if (step.about === "project") {
      facts.set(step.on, facts.get(step.on) ?? {});
      projects.set(
        `${step.on} ${step.name}`,
        project(step.name, { ...step.over, machine: step.on })
      );
    } else if (step.about === "trouble") {
      troubles.set(step.on, [...(troubles.get(step.on) ?? []), step.trouble]);
    } else if (step.about === "role") {
      ({ role } = step);
    } else if (step.about === "read") {
      ({ phase } = step);
    }
  }

  const machines = [...facts].map(([on, over]) => ({
    ...databaseMachine(
      on,
      [...databases.values()].flatMap(([of, each]) =>
        of === on ? [each] : []
      ),
      HOST_OPS
    ),
    ...over,
    role,
  }));

  return {
    role,
    snapshot: snapshotSchema.parse({
      machines,
      enroll: true,
      generatedAt: NOW,
      history: {
        latency: {},
        sampleSeconds: 60,
        startedAt: EARLIER,
        states: {},
        vitals: {},
      },
      key: "pub-key-123",
      latest: { t3: "1.0.0" },
      projectTroubles: Object.fromEntries(troubles),
      tailscale: true,
    }),
    state: {
      phase,
      projects: phase === "asking" ? null : [...projects.values()],
    },
  };
};

type Fleet = ReturnType<typeof fleetOf>;

const drawer = ({ role, snapshot, state }: Fleet) => {
  const drawn = new Map<string, string>();

  const user = {
    id: "4242",
    image: null,
    login: "made-up-user",
    name: "",
    role,
  };

  return (address: string) => {
    const before = drawn.get(address);

    if (before !== undefined) {
      return before;
    }

    const html = renderToStaticMarkup(
      <RoleContext value={role}>
        <HubPage
          projects={state}
          route={parseRoute(address)}
          snapshot={snapshot}
          status="signed-in"
          user={user}
        />
      </RoleContext>
    );

    drawn.set(address, html);

    return html;
  };
};

type Draw = ReturnType<typeof drawer>;

const UNKNOWN = /No such \w+|The hub knows no|This hub does not list/u;

const deadLink = (draw: Draw, from: string) => {
  for (const { attributes, text } of elementsOf(draw(from), "main a")) {
    const to = (attributes.get("href") ?? "").replaceAll("&amp;", "&");
    const page = to.startsWith("#/") ? textOf(draw(to)) : "";
    const said = UNKNOWN.exec(page);

    if (said !== null && !page.includes("This is what it last said")) {
      return `“${text}” on ${from} leads to ${to}, which says “${said[0]}”`;
    }
  }

  return null;
};

const countIn = (text: string) => Number(text.split(" ").at(-1));

const rowsOn = (html: string) => elementsOf(html, "main tbody tr").length;

const wrongTab = (draw: Draw, from: string) => {
  for (const { attributes, text } of elementsOf(draw(from), "a[data-tab]")) {
    const count = countIn(text);
    const to = attributes.get("href") ?? "";

    if (!Number.isNaN(count) && rowsOn(draw(to)) !== count) {
      return `the tab “${text}” leads to ${rowsOn(draw(to))} rows`;
    }
  }

  return null;
};

const waitingIn = (html: string, to: string) => {
  const [row] = elementsOf(
    html,
    `nav[aria-label="Pages"] a[href="${to}"] > span.tabular-nums`
  );

  return Number(row?.text.split(" ").at(0) ?? 0);
};

const bandsOf = (html: string) =>
  new Map(
    elementsOf(html, "main section > div > h2 > span").flatMap(
      ({ text }, at, all) =>
        at % 2 === 0 ? [[text, Number(all[at + 1]?.text)] as const] : []
    )
  );

const tabCount = (html: string, key: string) =>
  countIn(elementsOf(html, `a[data-tab="${key}"]`)[0]?.text ?? " 0");

const looksAt = (html: string, about: string) =>
  new Set(
    elementsOf(html, "main li h3, main li p").flatMap(({ text }, at, all) => {
      const said = all[at + 1]?.text ?? "";

      return said.startsWith(about) ? [`${text} ${said}`] : [];
    })
  ).size;

const wrongNumber = (draw: Draw, isRead: boolean) => {
  const home = draw("#/");
  const look = draw("#/look");
  const looks = waitingIn(home, "#/look");
  const listed = [...bandsOf(look).values()].reduce((a, b) => a + b, 0);

  if (listed !== looks) {
    return `the sidebar counts ${looks} that need a look, and their page ${listed}`;
  }

  const onHome = bandsOf(home).get("Needs a look") ?? 0;

  if (onHome !== looks) {
    return `the sidebar counts ${looks} that need a look, and Home ${onHome}`;
  }

  const agents = waitingIn(home, "#/agents");
  const blocked = tabCount(draw("#/agents"), "blocked");

  if (agents !== blocked) {
    return `the sidebar counts ${agents} agents that wait, and their page ${blocked}`;
  }

  const projects = tabCount(draw("#/projects"), "look");
  const troubled = looksAt(look, "Project on ");

  return projects === troubled || !isRead
    ? null
    : `Projects counts ${projects} that need a look, and Needs a look has ${troubled}`;
};

const brokenBy = (steps: readonly FleetStep[]) => {
  const shown = fleetOf(steps);
  const draw = drawer(shown);

  for (const step of steps) {
    const why =
      step.about === "visit"
        ? (deadLink(draw, step.page) ?? wrongTab(draw, step.page))
        : null;

    if (why !== null) {
      return why;
    }
  }

  return wrongNumber(draw, shown.state.phase === "ready");
};

/**
 * Every page of a hub that deploys, drawn from machines, projects, databases and agents in any state,
 * to people of each role. A number is the same wherever the page says it, a tab leads to as many rows
 * as it counts, and each link opens the thing it names.
 */
export const fleet: Search<FleetStep> = {
  broken: async (steps) => await Promise.resolve(brokenBy(steps)),
  steps: (random) => [
    ...Array.from({ length: 2 + random.int(10) }, () => stepOf(random)),
    { about: "visit", page: pageOf(random) },
  ],
};
