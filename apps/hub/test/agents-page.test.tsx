import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { FleetAgents } from "@/components/agents";
import { Nav } from "@/components/sidebar";
import type { Machine, Rex } from "@/lib/machines";

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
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
    vitals: null,
    ...over,
  }) satisfies Machine;

type Program = Rex["sessions"][number]["programs"][number];

const program = (app: string, status: Program["status"]) =>
  ({ app, status, name: app }) satisfies Program;

const rex = (sessions: Rex["sessions"]) =>
  ({
    sessions,
    address: "https://edge-7-rex.tail1234.ts.net",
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

const page = (machines: readonly Machine[], chosen: string | null = null) =>
  renderToStaticMarkup(<FleetAgents machine={chosen} machines={machines} />);

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, index) => index % 2 === 0)
    .join("");

const headings = (html: string) =>
  html
    .split("<h2")
    .slice(1)
    .map((part) =>
      textOf(part.slice(part.indexOf(">") + 1, part.indexOf("</h2>")))
    );

const rowOf = (html: string, text: string) =>
  `<li${html.split("<li").find((row) => row.includes(text)) ?? ""}`;

const options = (chosen: string | null) =>
  page(fleet, chosen)
    .split("<option")
    .slice(1)
    .map(
      (option) =>
        `${option.includes('selected=""') ? "* " : ""}${textOf(option.slice(option.indexOf(">") + 1, option.indexOf("</option>")))}`
    );

describe("the Agents page", () => {
  test("groups agents waiting, failed, working, done, idle, then status unknown, each with its count apart from its name", () => {
    expect(headings(page(fleet))).toEqual([
      "Waiting for you, 1",
      "Failed, 1",
      "Working, 1",
      "Done, 1",
      "Idle, 1",
      "Status unknown, 1",
    ]);
  });

  test("each row says the agent's name, its session and the machine, which it links to, and leaves its status to the group", () => {
    const row = rowOf(page(fleet), "Codex");

    const text = textOf(row.slice(0, row.indexOf("</li>")));

    expect(text).toBe("Codex api refactor in Rex on edge-7");
    expect(row).toContain('href="#/machines/edge-7"');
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

    expect(headings(html)).toEqual(["Waiting for you, 0", "Working, 1"]);
    expect(textOf(html)).not.toContain("zsh");
    expect(textOf(html)).not.toContain("vim");
  });

  test("marks an agent waiting for you and one that failed with marks of different shapes", () => {
    const html = page(fleet);

    const markOf = (session: string) => {
      const row = rowOf(html, session);

      return row.slice(row.indexOf("<span"), row.indexOf("</span>"));
    };

    expect(markOf("api refactor")).toContain("bg-destructive");
    expect(markOf("migrations")).toContain("<svg");
    expect(markOf("migrations")).not.toContain("bg-destructive");
  });

  test("a session with no name says so", () => {
    expect(textOf(rowOf(page(fleet), "Devin"))).toContain(
      "A session with no name"
    );
  });

  test("says in one line what it shows, and that an agent outside Rex does not show", () => {
    const html = page(fleet);
    const intro = textOf(html.slice(0, html.indexOf("<select")));

    expect(intro).toContain(
      "The coding agents Rex reports, from up to 20 terminals on each machine. An agent started outside Rex does not show."
    );
    expect(intro).not.toContain("edge-");
  });

  test("names the machines that show nothing below the list, and why when opened", () => {
    const html = page(fleet);
    const below = html.slice(html.indexOf("<details"));

    expect(html.indexOf("<details")).toBeGreaterThan(html.indexOf("</ul>"));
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

  test("keeps the waiting group when nothing waits, and leaves out the other empty ones", () => {
    const html = page([
      machine("edge-7", {
        rex: rex([
          { id: "s1", label: "api", programs: [program("claude", "working")] },
        ]),
      }),
    ]);

    expect(headings(html)).toEqual(["Waiting for you, 0", "Working, 1"]);
    expect(textOf(html)).toContain("No agent is waiting for you.");
  });

  test("offers every machine the hub knows in its select, and chooses all of them by default or for a name it does not know", () => {
    expect(options(null)).toEqual([
      "* All machines",
      "edge-7",
      "edge-9",
      "edge-6",
      "edge-3",
    ]);
    expect(options("edge-6")).toEqual([
      "All machines",
      "edge-7",
      "edge-9",
      "* edge-6",
      "edge-3",
    ]);
    expect(options("edge-99")[0]).toBe("* All machines");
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

    expect(headings(html)).toEqual(["Waiting for you, 1"]);
    expect(textOf(rowOf(html, "Claude Code"))).toContain("in Rex on edge-7");
  });

  test("shows one machine's agents, with that machine chosen", () => {
    const html = page(fleet, "edge-9");

    expect(headings(html)).toEqual(["Waiting for you, 0", "Failed, 1"]);
    expect(html).toMatch(/<option value="edge-9" selected="">/u);
  });

  test("with no machine running Rex, says so", () => {
    const text = textOf(page([machine("edge-5")]));

    expect(text).toContain(
      "No machine reports Rex, so the hub sees no agents."
    );
    expect(text).not.toContain("Show every machine’s agents");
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

  test("a machine the hub does not know shows every machine, and says so", () => {
    const html = page(fleet, "edge-99");

    expect(textOf(html)).toContain(
      "The hub knows no machine called “edge-99”, so this shows every machine."
    );
    expect(headings(html)).toHaveLength(6);
  });
});

const nav = (machines: readonly Machine[]) =>
  renderToStaticMarkup(
    <Nav
      counts={{ offline: 0, online: machines.length, t3: 0 }}
      machines={machines}
      route={{ kind: "overview" }}
      size="side"
    />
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
    expect(headings(page(machines))[0]).toBe("Waiting for you, 2");
  });

  test("is the current page on the Agents page, whatever machine it shows", () => {
    const html = renderToStaticMarkup(
      <Nav
        counts={{ offline: 0, online: 0, t3: 0 }}
        machines={[]}
        route={{ kind: "agents", machine: "edge-7" }}
        size="side"
      />
    );

    expect(html).toMatch(/aria-current="page"[^>]*href="#\/agents"/u);
  });
});
