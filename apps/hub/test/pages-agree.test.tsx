import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { factoryPart } from "@/components/factory-part";
import { HubPage } from "@/components/hub";
import { snapshotSchema } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

import { database, databaseMachine, failedAt } from "./support/databases";
import { elementsOf, textOf } from "./support/markup";
import { project, release } from "./support/projects";

await factoryPart.ask();

// WARNING: a page drawn without a browser takes 1970 for now, so every time here is near it.
const NOW = "1970-01-01T00:00:00Z";
const EARLIER = "1969-12-20T00:00:00Z";
const FAILED_BACKUP = { at: EARLIER, last: "failed", workedAt: null } as const;

const agent = (status: string) => ({
  app: "claude",
  block: status,
  name: status,
  status,
});

const MACHINES = [
  {
    ...databaseMachine(
      "edge-7",
      [
        database("shop-db", { last: failedAt("start", "It says no.") }),
        database("blog-db", {
          backup: { dumps: [], last: FAILED_BACKUP, running: false },
          projects: [{ connected: true, env: "DATABASE_URL", project: "blog" }],
        }),
      ],
      ["database", "deploy", "journal", "project", "project-log"]
    ),
    backup: FAILED_BACKUP,
    rex: {
      dnsName: null,
      sessions: [
        {
          id: "s-1",
          label: "work",
          programs: ["blocked", "blocked", "done", "working"].map(agent),
        },
      ],
      startedAt: EARLIER,
      version: "1.0.0",
    },
    runs: [
      {
        endedAt: EARLIER,
        id: "run-1",
        startedAt: EARLIER,
        status: "failed",
        tail: ["It said no."],
        what: "update",
      },
    ],
    vitals: {
      bootedAt: EARLIER,
      cores: 4,
      cpu: 10,
      disk: { total: 100, used: 97 },
      load: 0.1,
      memory: { total: 100, used: 10 },
      network: null,
    },
  },
  { ...databaseMachine("edge-8", []), state: "offline" },
  databaseMachine("mac.home", null),
];

const PROJECTS = [
  project("shop", {
    domains: [
      { certificate: "waiting", name: "a.example.com" },
      { certificate: "valid", name: "b.example.com" },
    ],
    releases: [
      release("2", { outcome: "failed", step: "check", why: "It said no." }),
      release("1"),
    ],
  }),
  project("blog", {
    backup: { last: FAILED_BACKUP, running: false },
    data: [{ path: "/data", volume: "made-up" }],
    watch: { days: [], since: EARLIER, up: false, why: "It says no." },
  }),
  project("docs", { machine: "edge-8", online: false, running: false }),
];

const REMOVED = {
  live: null,
  project: "removed",
  release: "4",
  trouble: "failed",
};

const SNAPSHOT = snapshotSchema.parse({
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
  latest: { t3: "1.0.0", t3os: null },
  machines: MACHINES,
  projectTroubles: { "edge-7": [REMOVED] },
  tailscale: true,
});

const drawn = new Map<string, string>();

const draw = (address: string) => {
  const html =
    drawn.get(address) ??
    renderToStaticMarkup(
      <HubPage
        projects={{ phase: "ready", projects: PROJECTS }}
        route={parseRoute(address)}
        snapshot={SNAPSHOT}
        status="signed-in"
      />
    );

  drawn.set(address, html);

  return html;
};

const PAGES = [
  "#/",
  "#/look",
  "#/machines",
  "#/agents",
  "#/projects",
  "#/databases",
  "#/releases",
  "#/domains",
  "#/backups",
  "#/backups/setup",
  "#/setups/new?machine=edge-7&machine=edge-8",
  "#/topology",
  "#/topology/project/edge-7/shop",
  "#/setups",
  "#/setups/devbox/files",
  "#/marketplace",
  "#/marketplace/installed",
  "#/marketplace/claude",
  "#/machines/edge-7",
  "#/machines/edge-8",
  "#/machines/mac.home",
  "#/projects/edge-7/shop",
  "#/databases/edge-7/blog-db",
];

const linksIn = (address: string, selector: string) =>
  elementsOf(draw(address), selector).map(({ attributes, text }) => ({
    text,
    to: (attributes.get("href") ?? "").replaceAll("&amp;", "&"),
  }));

const countIn = (text = "") => Number(/\d+/u.exec(text)?.[0] ?? 0);

const waiting = (page: string) =>
  countIn(
    elementsOf(
      draw("#/"),
      `nav[aria-label="Pages"] a[href="${page}"] > span.tabular-nums`
    )[0]?.text
  );

const tab = (page: string, key: string) =>
  countIn(elementsOf(draw(page), `a[data-tab="${key}"]`)[0]?.text);

const headed = (page: string) =>
  elementsOf(draw(page), "main section > div > h2").map(({ text }) => text);

const sum = (counts: readonly number[]) => counts.reduce((a, b) => a + b, 0);

describe("the pages of a hub with something wrong everywhere", () => {
  test.each(PAGES)("%s links only to what the hub has", (page) => {
    const dead = linksIn(page, "main a").filter(
      ({ to }) =>
        to.startsWith("#/") &&
        /No such \w+|The hub knows no|This hub does not list/u.test(
          textOf(draw(to))
        )
    );

    expect(dead).toEqual([]);
  });

  test("each tab counts the rows it leads to", () => {
    const tabs = PAGES.flatMap((page) => linksIn(page, "a[data-tab]")).filter(
      ({ text }) => /\d/u.test(text)
    );

    expect(tabs.length).toBeGreaterThan(10);
    expect(
      tabs.map(
        ({ to }) =>
          elementsOf(
            draw(to),
            "main tbody tr, main li a[data-row], main [data-line]"
          ).length
      )
    ).toEqual(tabs.map(({ text }) => countIn(text)));
  });

  test("the sidebar, Home and Needs a look count the same", () => {
    const looks = waiting("#/look");

    expect(looks).toBeGreaterThan(5);
    expect(sum(headed("#/look").map(countIn))).toBe(looks);
    expect(headed("#/")[0]).toBe(`Needs a look${looks}`);
  });

  test("Projects and Needs a look count the same projects", () => {
    const troubled = elementsOf(
      draw("#/look"),
      "main [data-line] .line-name"
    ).flatMap(({ text }) => {
      const [name, on] = text.split("Project on ");

      return on === undefined ? [] : [name];
    });

    expect(new Set(troubled).size).toBe(2);
    expect(tab("#/projects", "look")).toBe(2);
  });

  test("the sidebar and Factory count the same agents that need a person", () => {
    const [heading] = elementsOf(draw("#/agents"), ".factory-needs h2");

    expect(waiting("#/agents")).toBe(2);
    expect(countIn(heading?.text)).toBe(2);
  });
});
