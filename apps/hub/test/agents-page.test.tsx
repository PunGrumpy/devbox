import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { FleetAgents } from "@/components/agents";
import { Nav } from "@/components/sidebar";
import type { AgentStatus } from "@/lib/agents";
import type { Machine, Rex } from "@/lib/machines";
import { markOf } from "@/lib/marks";

import { namedAccounts, otherAccounts, otherThreads } from "../dev/t3-work";
import { machine } from "./support/machine";
import { elementsOf, textOf } from "./support/markup";

const NOW = Date.parse("2026-12-28T09:00:00Z");

type Program = Rex["sessions"][number]["programs"][number];

const program = (app: string, status: Program["status"]) =>
  ({ app, status, name: app }) satisfies Program;

const rex = (sessions: Rex["sessions"]) =>
  ({
    sessions,
    dnsName: "edge-7-rex.tail1234.ts.net",
    startedAt: "2026-12-02T08:00:00Z",
    version: "0.1.0",
  }) satisfies Rex;

const fleet = [
  machine("edge-7", {
    rex: rex([
      {
        id: "s1",
        label: "api refactor",
        programs: [
          program("codex", "blocked"),
          program("claude", "working"),
          program("opencode", "done"),
        ],
      },
      {
        id: "s2",
        label: null,
        programs: [program("devin", "idle"), program("grok", null)],
      },
    ]),
  }),
  machine("edge-9", {
    rex: rex([
      {
        id: "s1",
        label: "migrations",
        programs: [program("claude", "failed")],
      },
    ]),
  }),
  machine("edge-6", { installed: { agents: ["claude"], tools: null } }),
  machine("edge-3", { state: "offline" }),
];

const page = (
  machines: readonly Machine[],
  chosen: string | null = null,
  status: AgentStatus | null = null
) =>
  renderToStaticMarkup(
    <FleetAgents
      machine={chosen}
      machines={machines}
      now={NOW}
      status={status}
    />
  );

const textsOf = (html: string, selector: string) => {
  const texts: string[][] = [];

  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        const current = element.getAttribute("aria-current") === "true";

        texts.push([current ? "* " : ""]);
      },
      text: ({ text }) => {
        texts.at(-1)?.push(text);
      },
    })
    .transform(html);

  return texts.map((parts) => parts.join("").trim());
};

const tabsOf = (html: string) => textsOf(html, "nav a");

const statusesOf = (html: string) => textsOf(html, "section h2");

const listOf = (html: string) => {
  const from = html.indexOf('placeholder="Search agents"');

  return html.slice(from, html.indexOf("<details", from));
};

const rowsOf = (html: string) =>
  listOf(html)
    .split("<li>")
    .slice(1)
    .map((row) => textOf(row.split("</li>")[0] ?? "").trim());

const rowOf = (html: string, text: string) =>
  listOf(html)
    .split("<li>")
    .find((row) => textOf(row).includes(text)) ?? "";

describe("the Agents page", () => {
  test("offers every agent and each status as a tab with its count, and lists waiting for you first", () => {
    const html = page(fleet);

    expect(tabsOf(html)).toEqual([
      "* All 6",
      "Waiting 1",
      "Failed 1",
      "Working 1",
      "Done 1",
      "Idle 1",
      "Status unknown 1",
    ]);
    expect(statusesOf(html)).toEqual([
      "Waiting for you",
      "Failed",
      "Working",
      "Done",
      "Idle",
      "Status unknown",
    ]);
  });

  test("a row is what the agent is at, over which agent and where, and leads to the machine from Rex", () => {
    const html = page(fleet);

    expect(rowsOf(html)).toEqual([
      "api refactorCodex in Rex on edge-7",
      "migrationsClaude Code in Rex on edge-9",
      "api refactorClaude Code in Rex on edge-7",
      "api refactorOpenCode in Rex on edge-7",
      "DevinRex on edge-7",
      "Grok BuildRex on edge-7",
    ]);
    expect(rowOf(html, "Codex")).toContain('href="#/machines/edge-7"');
  });

  test("a status's tab lists only its agents, at its own address, and keeps the machine the address names", () => {
    const html = page(fleet, null, "working");

    expect(statusesOf(html)).toEqual(["Working"]);
    expect(tabsOf(html)).toContain("* Working 1");
    expect(html).toContain('href="#/agents?status=working"');
    expect(page(fleet, "edge-9")).toContain(
      'href="#/agents?machine=edge-9&amp;status=failed"'
    );
  });

  test("leaves out a shell or an editor in a terminal, and does not count it", () => {
    const html = page([
      machine("edge-7", {
        rex: rex([
          {
            id: "s1",
            label: "api",
            programs: [
              { app: null, name: "zsh", status: null },
              { app: null, name: "vim", status: null },
              program("claude", "working"),
            ],
          },
        ]),
      }),
    ]);

    expect(tabsOf(html)).toEqual([
      "* All 1",
      "Waiting 0",
      "Working 1",
      "Idle 0",
    ]);
    expect(textOf(html)).not.toContain("zsh");
    expect(textOf(html)).not.toContain("vim");
  });

  test("marks an agent waiting for you and one that failed with Rex's danger dot, under headings that tell them apart", () => {
    const html = page(fleet);

    expect(rowOf(html, "Codex")).toContain("bg-destructive");
    expect(rowOf(html, "migrations")).toContain("bg-destructive");
    expect(rowOf(html, "Devin")).not.toContain("bg-destructive");
    expect(statusesOf(html).slice(0, 2)).toEqual(["Waiting for you", "Failed"]);
  });

  test("starts with its tabs, then its search, the rows, and the line about machines with none", () => {
    const html = page(fleet);

    const order = [
      '<nav aria-label="Status"',
      'placeholder="Search agents"',
      "Waiting for you",
      "<details",
    ].map((text) => html.indexOf(text));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  test("names the machines that show nothing below the list, and why when opened", () => {
    const html = page(fleet);
    const below = html.slice(html.indexOf("<details"));

    expect(html.indexOf("<details")).toBeGreaterThan(html.lastIndexOf("</ul>"));
    expect(textOf(below.slice(0, below.indexOf("</summary>")))).toBe(
      "No agents from edge-6 and edge-3"
    );
    expect(textOf(below)).toContain(
      "edge-3 is offline, and the hub has no agents for a machine it cannot reach."
    );
    expect(textOf(below)).toContain(
      "edge-6 has agents installed, and an older devbox that does not say which of them run. Update it there."
    );
  });

  test("names no machine below the list when every one reports", () => {
    expect(page(fleet.slice(0, 2))).not.toContain("<details");
  });

  test("keeps the Waiting tab when nothing waits, and says so in one line under it", () => {
    const working = [
      machine("edge-7", {
        rex: rex([
          { id: "s1", label: "api", programs: [program("claude", "working")] },
        ]),
      }),
    ];

    const html = page(working, null, "blocked");

    expect(tabsOf(html)).toContain("* Waiting 0");
    expect(statusesOf(html)).toEqual([]);
    expect(textOf(html)).toContain("No agent is waiting for you.");
    expect(html).toContain('href="#/agents">See every agent</a>');
  });

  test("lists the agents of a machine whose spoke does not trust this hub", () => {
    const html = page([
      machine("edge-7", {
        rex: rex([
          { id: "s1", label: "api", programs: [program("claude", "blocked")] },
        ]),
        spoke: "untrusted",
      }),
    ]);

    expect(statusesOf(html)).toEqual(["Waiting for you"]);
    expect(rowsOf(html)).toEqual(["apiClaude Code in Rex on edge-7"]);
  });

  test("shows one machine's agents, and offers no machine filter of its own", () => {
    const html = page(fleet, "edge-9");

    expect(tabsOf(html)).toEqual([
      "* All 1",
      "Waiting 0",
      "Failed 1",
      "Working 0",
      "Idle 0",
    ]);
    expect(html).not.toContain('role="combobox"');
  });

  test("with no machine that says which agents run, says so, and offers no tabs or search", () => {
    const html = page([machine("edge-5")]);
    const text = textOf(html);

    expect(text).toContain(
      "No machine says which agents run on it. One with a newer devbox does."
    );
    expect(text).not.toContain("Show every machine’s agents");
    expect(html).not.toContain('aria-label="Status"');
    expect(html).not.toContain("Search agents");
  });

  test("with Rex running and no session, says so", () => {
    expect(textOf(page([machine("edge-7", { rex: rex([]) })]))).toContain(
      "Rex reports no open session on edge-7."
    );
  });

  test("a machine that shows nothing says why once, and offers to show every machine", () => {
    const html = page(fleet, "edge-3");

    const reason =
      "edge-3 is offline, and the hub has no agents for a machine it cannot reach.";

    expect(textOf(html).split(reason)).toHaveLength(2);
    expect(html).not.toContain("<details");
    expect(html).toContain('href="#/agents"');
    expect(textOf(html)).toContain("Show every machine’s agents");
  });

  test("a machine the hub does not know shows every machine, and says so above the list", () => {
    const html = page(fleet, "edge-99");

    const note =
      "The hub knows no machine called “edge-99”, so this shows every machine.";

    expect(textOf(html)).toContain(note);
    expect(html.indexOf(note)).toBeLessThan(html.indexOf("<ul"));
    expect(tabsOf(html)[0]).toBe("* All 6");
  });
});

const T3 = {
  environmentId: "env-2",
  label: "cloud-2",
  latencyMs: 9,
  link: null,
  url: null,
  version: "1.0.0",
};

const inT3 = machine("cloud-2", {
  accounts: otherAccounts(NOW),
  t3: T3,
  t3Work: { ...otherThreads(NOW), more: 0, unread: null },
});

describe("the Agents page of a machine with T3 Code", () => {
  const html = page([inT3]);

  test("opens the thread in T3 Code from its row, which has its account, pull request and time", () => {
    const row = rowOf(html, "Move the queue to Valkey");

    expect(row).toContain(
      'href="https://app.t3.codes/threads/env-2/thread-31"'
    );
    expect(textOf(row)).toBe(
      "Move the queue to Valkey6m agoClaude Code, shop in T3 Code on cloud-2Work1 helperPull request #88 draft"
    );
  });

  test("folds a helper that works into the thread that started it, and never one that waits", () => {
    expect(
      elementsOf(html, "a[data-row]")
        .slice(0, 4)
        .map(({ text }) => text)
    ).toEqual([
      "Check the queue keeps its order",
      "Index the support pages",
      "Move the queue to Valkey",
      "Plan the next release",
    ]);
    expect(html).toContain('aria-expanded="false"');
    expect(textOf(html)).not.toContain("Write the way back");
  });

  test("says why an agent failed where its account shows it", () => {
    expect(textOf(rowOf(html, "Index the support pages"))).toContain(
      "Its account is at its limit, which resets in 4d."
    );
  });

  test("shows the newest six at rest, and leads to the tab that has them all", () => {
    expect(rowsOf(html).slice(-2)).toEqual([
      "Pin the base image30h agoClaude Code, api in T3 Code on cloud-2Batch",
      "Show all 8",
    ]);
    expect(html).toContain('href="#/agents?status=idle"');
    expect(rowsOf(page([inT3], null, "idle"))).toHaveLength(8);
  });

  test("shows the accounts above the work, and names the machine only when there are two", () => {
    const cards = (machines: readonly Machine[]) =>
      elementsOf(page(machines), "h3").length;

    expect(html.indexOf("Accounts")).toBeLessThan(html.indexOf("<nav"));
    expect(cards([inT3])).toBe(4);
    expect(textOf(html)).not.toContain("Claude Max on cloud-2");

    const box = machine("box-1", { accounts: namedAccounts(NOW) });
    const both = page([box, inT3]);

    expect(cards([box, inT3])).toBe(6);
    expect(textOf(both)).toContain("Show all 16");
    expect(textOf(both)).toMatch(/on box-1Not signed in/u);
    expect(textOf(both)).toContain("ResearchClaude Pro on cloud-2");
  });

  test("shows a machine's accounts though it has no agent", () => {
    const quiet = machine("box-1", { accounts: namedAccounts(NOW) });

    expect(textOf(page([quiet]))).toContain("Accounts");
  });
});

describe("the Agents page of a machine with agents in other apps", () => {
  const html = page([
    machine("edge-7", {
      otherAgents: {
        agents: [
          {
            account: null,
            agent: "claude",
            app: "herdr",
            id: "a1",
            place: "Checkout",
            project: "shop",
            status: "waiting",
            title: "Round the totals",
            updatedAt: "2026-12-28T08:56:00Z",
          },
          {
            account: "nights",
            agent: "codex",
            app: "tmux",
            id: "a2",
            place: null,
            project: null,
            status: "unknown",
            title: null,
            updatedAt: null,
          },
        ],
        more: 4,
      },
    }),
  ]);

  test("says which app each runs in, by its mark and in words, and where in it", () => {
    const [waiting, unknown] = ["Round the totals", "tmux"].map((text) =>
      rowOf(html, text)
    );

    expect(rowsOf(html)).toEqual([
      "Round the totals4m agoClaude Code, shop in herdr on edge-7, workspace Checkout",
      "Codextmux on edge-7nights",
    ]);
    expect(waiting).toContain(markOf("herdr")?.path ?? "no mark");
    expect(unknown).toContain('data-monogram="T"');
  });

  test("says how many the machine left out, below the rows", () => {
    const line = "Not listed here: 4 on edge-7.";

    expect(html.indexOf(line)).toBeGreaterThan(html.lastIndexOf("</ul>"));
  });
});

const nav = (machines: readonly Machine[]) =>
  renderToStaticMarkup(
    <Nav machines={machines} route={{ kind: "overview" }} />
  );

const agentsLink = (html: string) => {
  const start = html.lastIndexOf("<a ", html.indexOf('href="#/agents"'));

  return textOf(html.slice(start, html.indexOf("</a>", start)));
};

const waitingOn = (count: number) =>
  machine("edge-7", {
    rex: rex([
      {
        id: "s1",
        label: null,
        programs: [
          ...Array.from({ length: count }, () => program("claude", "blocked")),
          program("codex", "failed"),
        ],
      },
    ]),
  });

describe("the sidebar's Agents link", () => {
  test("counts the agents waiting for you, in words, only when there are any", () => {
    expect(
      [0, 1, 4].map((count) => agentsLink(nav([waitingOn(count)])))
    ).toEqual(["Agents", "Agents1 waiting", "Agents4 waiting"]);
  });

  test("counts what the Agents page shows as waiting, and nothing from an offline machine", () => {
    const machines = [
      waitingOn(2),
      machine("edge-3", {
        rex: rex([
          { id: "s1", label: null, programs: [program("claude", "blocked")] },
        ]),
        state: "offline",
      }),
    ];

    expect(agentsLink(nav(machines))).toBe("Agents2 waiting");
    expect(tabsOf(page(machines))[1]).toBe("Waiting 2");
  });

  test("is the current page on the Agents page, whatever machine it shows", () => {
    const html = renderToStaticMarkup(
      <Nav machines={[]} route={{ kind: "agents", machine: "edge-7" }} />
    );

    expect(html).toMatch(/aria-current="page"[^>]*href="#\/agents"/u);
  });
});
