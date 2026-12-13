import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { FleetAgents } from "@/components/agents";
import { Nav } from "@/components/sidebar";
import type { AgentStatus } from "@/lib/agents";
import type { Machine, Rex } from "@/lib/machines";

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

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
    <FleetAgents machine={chosen} machines={machines} status={status} />
  );

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, index) => index % 2 === 0)
    .join("");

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

const statusesOf = (html: string) => textsOf(html, "tbody td:nth-child(5)");

const rowOf = (html: string, text: string) =>
  `<tr${html.split("<tr").find((row) => row.includes(text)) ?? ""}`;

const cellsOf = (row: string) =>
  row
    .split("<td")
    .slice(1)
    .map((cell) => textOf(`<td${cell}`).trim());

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

  test("heads its columns Agent, Project, Machine, Where and Status", () => {
    expect(textsOf(page(fleet), 'th[scope="col"]')).toEqual([
      "Agent",
      "Project",
      "Machine",
      "Where",
      "Status",
    ]);
  });

  test("each row says the agent's name, its session, the machine, which it links to, where it runs and how it is doing", () => {
    const row = rowOf(page(fleet), "Codex");

    expect(cellsOf(row.slice(0, row.indexOf("</tr>")))).toEqual([
      "Codex",
      "api refactor",
      "edge-7",
      "Rex",
      "Waiting for you",
    ]);
    expect(row).toContain('href="#/machines/edge-7"');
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

  test("marks an agent waiting for you and one that failed with marks of different shapes", () => {
    const html = page(fleet);

    const markOf = (session: string) => {
      const row = rowOf(html, session);

      return row.slice(
        row.lastIndexOf("<td"),
        row.indexOf("</td>", row.lastIndexOf("<td"))
      );
    };

    const drawn = (session: string) =>
      /<path d="(?<path>[^"]+)"/u.exec(markOf(session))?.groups?.path;

    expect(markOf("api refactor")).toContain("text-destructive");
    expect(markOf("migrations")).toContain("text-destructive");
    expect(drawn("api refactor")).toBeString();
    expect(drawn("migrations")).toBeString();
    expect(drawn("api refactor")).not.toBe(drawn("migrations"));
  });

  test("a session with no name says so", () => {
    expect(textOf(rowOf(page(fleet), "Devin"))).toContain(
      "A session with no name"
    );
  });

  test("starts with its tabs, then its search, then the table, and says below it what it shows, after the line about machines with none", () => {
    const html = page(fleet);

    const foot =
      "The coding agents Rex reports, from up to 20 terminals on each machine. An agent started outside Rex does not show.";

    const order = [
      '<nav aria-label="Status"',
      'placeholder="Search agents"',
      '<table aria-label="Agents"',
      "<details",
    ].map((text) => html.indexOf(text));

    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(html.indexOf(foot)).toBeGreaterThan(html.indexOf("</details>"));
    expect(textOf(html).endsWith(foot)).toBe(true);
  });

  test("names the machines that show nothing below the list, and why when opened", () => {
    const html = page(fleet);
    const below = html.slice(html.indexOf("<details"));

    expect(html.indexOf("<details")).toBeGreaterThan(html.indexOf("</table>"));
    expect(textOf(below.slice(0, below.indexOf("</summary>")))).toBe(
      "No agents from edge-6 and edge-3"
    );
    expect(textOf(below)).toContain(
      "edge-3 is offline, and the hub has no agents for a machine it cannot reach."
    );
    expect(textOf(below)).toContain(
      "edge-6 has agents installed and reports no apps, so the hub cannot tell whether Rex is there."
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
    expect(html).not.toContain("<table");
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
    expect(cellsOf(rowOf(html, "Claude Code"))).toContain("edge-7");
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

  test("with no machine running Rex, says so, and offers no tabs or search", () => {
    const html = page([machine("edge-5")]);
    const text = textOf(html);

    expect(text).toContain(
      "No machine reports Rex, so the hub sees no agents."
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
    expect(html.indexOf(note)).toBeLessThan(html.indexOf("<table"));
    expect(tabsOf(html)[0]).toBe("* All 6");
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
