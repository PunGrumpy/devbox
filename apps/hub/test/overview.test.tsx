import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { ActionNotice, ActionResult } from "@/components/actions";
import { RetryView, UpdateView } from "@/components/attention";
import { Overview } from "@/components/pages";
import type { MachineActionState } from "@/lib/actions";
import { attention } from "@/lib/attention";
import { latencyBands } from "@/lib/latency";
import { latencyNote } from "@/lib/machines";
import type { Machine, Outage, Snapshot } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { hrefOf } from "@/lib/route";
import { reportOf, setupReducer, setupStart } from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";
import { fleetStats } from "@/lib/uptime";

const GB = 1024 ** 3;
const NOW = Date.parse("2026-12-02T10:00:00Z");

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

const snapshot = (machines: readonly Machine[]) =>
  ({
    cloudflare: null,
    enroll: false,
    generatedAt: "2026-12-02T10:00:00Z",
    history: {
      latency: {},
      vitals: {},
      sampleSeconds: 60,
      startedAt: "2026-12-01T10:00:00Z",
      states: {},
    },
    key: null,
    latest: { t3: "0.9.4" },
    looping: {},
    machines: [...machines],
    tailscale: true,
  }) satisfies Snapshot;

const DISABLED = 'disabled=""';

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const linkTexts = (html: string) =>
  [...html.matchAll(/<a [^>]*>(?<text>.*?)<\/a>/gu)].map(({ groups }) =>
    textOf(groups?.text ?? "")
  );

const overview = (
  machines: readonly Machine[],
  latency: readonly (readonly number[])[] = [],
  outages?: readonly Outage[],
  watched?: Snapshot["watched"]
) => {
  const shot = snapshot(machines);
  const items = attention(shot, NOW);

  return renderToStaticMarkup(
    <Overview
      bands={latencyBands(latency, 60)}
      charts={{
        latency: [],
        latencyNote: latencyNote(
          shot.history,
          machines.map(({ name }) => name)
        ),
        online: [],
      }}
      items={items}
      machines={machines}
      now={NOW}
      online={[]}
      outages={outages}
      p50={46}
      stats={fleetStats(
        {
          ...shot,
          outages: outages === undefined ? undefined : [...outages],
          watched,
        },
        NOW
      )}
      tailscale
      uptime={97.8}
    />
  );
};

const t3 = {
  environmentId: "env-1",
  label: "T3 Code",
  latencyMs: 40,
  link: null,
  url: null,
  version: null,
};

const fleet = [
  machine("edge-7", { t3: { ...t3, version: "0.9.4" } }),
  machine("edge-9", {
    chosen: { agents: ["claude", "grok"], apps: [], tools: [], skills: [] },
    installed: { agents: ["claude"], tools: [] },
    runs: [
      {
        endedAt: "2026-12-02T09:48:00Z",
        id: "20261202T094600000Z-aaa",
        startedAt: "2026-12-02T09:46:00Z",
        status: "failed",
        tail: ["error: no space left on device"],
        what: "apply",
      },
    ],
    t3: { ...t3, version: "0.9.2" },
    vitals: {
      cpu: null,
      disk: { total: 200 * GB, used: 172 * GB },
      load: 0.3,
      memory: { total: 16 * GB, used: 4 * GB },
      network: null,
    },
  }),
  machine("edge-15", {
    state: "offline",
    tailscale: {
      dns: "edge-15.tail1234.ts.net",
      ip: "tailscale-ip-21",
      lastSeen: "2026-12-02T08:00:00Z",
      online: false,
      os: "linux",
    },
  }),
];

describe("the Overview", () => {
  test("greets the person, then says in one sentence how the fleet is, above everything else", () => {
    const text = textOf(overview(fleet));
    const sentence = "3 machines, 1 offline. 4 other things need a look.";

    expect(text).toMatch(/^Good (?:morning|afternoon|evening)/u);
    expect(text).toContain(sentence);
    expect(text.indexOf(sentence)).toBeLessThan(text.indexOf("Machines"));
  });

  test("before the hub has a sample of any machine, both fleet charts say there is no history yet", () => {
    const text = textOf(overview(fleet));

    expect(text).toContain("uptimeNo history yet.");
    expect(text).toContain("Latency to the hubNo history yet.");
    expect(text).not.toContain("p99p95p50");
    expect(text).not.toContain("Offline for the last 24 hours");
  });

  test("says calmly that nothing needs you when nothing does", () => {
    const text = textOf(overview([machine("edge-7")]));

    expect(text).toContain("Needs a look");
    expect(text).toContain("Nothing needs you.");
    expect(text).not.toContain("View all");
  });

  test("claims no more than that nothing needs you, with a machine that has no T3 Code", () => {
    const text = textOf(
      overview([machine("edge-7"), machine("edge-3", { state: "online" })])
    );

    expect(text).toContain("Nothing needs you.");
    expect(text).not.toContain("answers");
  });

  test("an agent waiting for you opens the Agents page on its machine", () => {
    const html = overview([
      machine("edge-7", {
        rex: {
          dnsName: null,
          sessions: [
            {
              id: "s1",
              label: "api",
              programs: [{ app: "codex", name: "codex", status: "blocked" }],
            },
          ],
          startedAt: "2026-12-02T08:00:00Z",
          version: "0.1.0",
        },
      }),
    ]);

    const row = html.slice(html.indexOf("Codex in api"));

    expect(textOf(row)).toContain("View agents");
    expect(row).toContain('href="#/agents?machine=edge-7"');
  });

  test("has no Needs a look for a hub with no machines yet, only the way to add one", () => {
    const text = textOf(overview([]));

    expect(text).not.toContain("Needs a look");
    expect(text).toContain("No machines yet.");
  });

  test("opens with the headline numbers, then what needs a look, then agents and updates, then the fleet's health, and holds no table of machines", () => {
    const html = overview(fleet);
    const text = textOf(html);
    const at = (part: string) => text.indexOf(part);

    expect(at("Overviewlive")).toBeGreaterThan(-1);
    expect(at("Overviewlive")).toBeLessThan(at("Needs a look"));
    expect(at("Needs a look")).toBeLessThan(at("Top 5 by CPU"));
    expect(at("Top 5 by CPU")).toBeLessThan(at("Agents"));
    expect(at("Agents")).toBeLessThan(at("Updates"));
    expect(at("Updates")).toBeLessThan(at("Machines online"));
    expect(text).toContain("97.8% uptime");
    expect(text).not.toContain("Refresh");
    expect(html).not.toContain("<table");
  });

  test("says how many machines are in each state in its Machines cell, which opens the Machines page", () => {
    const some = statsCard(overview(fleet));
    const all = statsCard(overview([machine("edge-7"), machine("edge-9")]));

    expect(textOf(some)).toContain("Machines2of 31 offline");
    expect(textOf(all)).toContain("Machines2of 2All online");
    expect(some).toContain(
      `href="${hrefOf({ kind: "machines", state: null })}"`
    );
  });

  test("says the fleet's p50 at the head of its latency chart", () => {
    const text = textOf(overview(fleet, [[40, 44, 52, 46]]));

    expect(text).toContain("Latency to the hubp99p95p5046 ms p50");
  });

  test("a row whose one thing to do is to open its own machine has no button of its own, since its machine's name is that link", () => {
    const html = overview(fleet);
    const from = html.indexOf("Offline for 2h");

    const row = html.slice(
      html.lastIndexOf("<li", from),
      html.indexOf("</li>", from)
    );

    expect(textOf(html)).not.toContain("View machine");
    expect(linkTexts(row)).toEqual(["edge-15"]);
    expect(row).toContain(
      `href="${hrefOf({ kind: "machine", name: "edge-15", tab: "overview" })}"`
    );
  });

  test("lists each item as a sentence over its machine, most urgent first, the first four of them", () => {
    const text = textOf(overview(fleet));

    const panel = text.slice(
      text.indexOf("Needs a look"),
      text.indexOf("Top 5")
    );

    const at = (part: string) => panel.indexOf(part);

    expect(panel).toContain("Needs a look5, 1 urgent");
    expect(panel).toContain(
      "Needs you now: Could not change its agents, apps, tools and skills.edge-9 · error: no space left on device"
    );
    expect(panel).toContain(
      "Warning: Disk is 86% full.edge-9 · 172 of 200 GiB."
    );
    expect(panel).toContain(
      "Warning: One thing it chose is missing.edge-9 · edge-9 chose Grok Build but does not have it."
    );
    expect(panel).toContain("Warning: Offline for 2h.edge-15 · 2h ago");
    expect(at("Needs you now")).toBeLessThan(at("Warning"));
    expect(panel).not.toContain("T3 Code 0.9.4 is out.");
    expect(panel).not.toContain("Nothing else needs a look.");
  });

  test("offers View all in its head when there are more than four, which opens the list it holds", () => {
    const html = overview(fleet);
    const button = /<button[^>]*>View all/u.exec(html)?.[0] ?? "";
    const list = /aria-controls="(?<id>[^"]+)"/u.exec(button)?.groups?.id;

    expect(button).toContain('aria-expanded="false"');
    expect(list).toBeDefined();
    expect(html).toContain(`<ol id="${list}"`);
  });

  test("shows every row and says nothing else needs a look when there are four or fewer", () => {
    const text = textOf(
      overview(fleet.filter(({ name }) => name !== "edge-9"))
    );

    expect(text).toContain("Warning: Offline for 2h.");
    expect(text).toContain("Nothing else needs a look.");
    expect(text).not.toContain("View all");
  });

  test("holds the services a machine's devboxd says failed, as that machine's own page does", () => {
    const text = textOf(
      overview([
        machine("node-8", {
          host: {
            disks: [],
            ops: [],
            ports: [],
            processes: [],
            receivedAt: "2026-12-02T09:59:30Z",
            root: true,
            services: [
              {
                active: "failed",
                description: "",
                restarts: 0,
                since: null,
                sub: "failed",
                unit: "nginx.service",
              },
            ],
            swap: null,
            updates: null,
          },
        }),
      ])
    );

    expect(text).toContain("Needs a look1, 1 urgent");
    expect(text).toContain(
      "Needs you now: 1 service failed.node-8 · nginx.service"
    );
    expect(text).toContain("1 thing needs a look.");
  });

  test("names each machine that needs you in Needs a look, as a link to it, in place of a table's marks", () => {
    const html = overview(fleet);
    const panel = framed(html, "Needs a look");

    expect(html).not.toContain("data-row");
    expect(new Set(linkTexts(panel))).toEqual(
      new Set(["edge-9", "edge-15", "View log"])
    );
  });
});

const outage = (name: string, hoursAgo: number) =>
  ({
    machine: name,
    since: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
    until: new Date(NOW - (hoursAgo - 1) * 3_600_000).toISOString(),
  }) satisfies Outage;

const outagesPanel = (html: string) =>
  html.slice(
    html.indexOf("Outages</h2>"),
    html.indexOf("</section>", html.indexOf("Outages</h2>"))
  );

const framed = (html: string, title: string) => {
  const heading = html.indexOf(`>${title}</h2>`);

  return heading === -1
    ? ""
    : html.slice(
        html.lastIndexOf("<section", heading),
        html.indexOf("</section>", heading)
      );
};

const statsCard = (html: string) => framed(html, "Overview");

describe("The headline numbers on the Overview", () => {
  const watched = {
    "edge-7": "2026-10-01T10:00:00Z",
    "edge-9": "2026-10-01T10:00:00Z",
  };

  test("come first in a live Overview panel, above Needs a look, each a label, a value and a line under it", () => {
    const html = overview(fleet, [], [outage("edge-9", 30)], watched);
    const card = statsCard(html);

    expect(html.indexOf(">Overview</h2>")).toBeLessThan(
      html.indexOf("Needs a look")
    );
    expect(textOf(card)).toContain("Overviewlive");
    expect(textOf(card)).toContain("Machines2of 31 offline");
    expect(textOf(card)).toContain("Uptime, 30 days99.93%1 outage");
    expect(textOf(card)).toContain("Average CPU");
  });

  test("link Machines to the Machines page", () => {
    const card = statsCard(overview(fleet, [], [], watched));

    expect(card).toContain(
      `href="${hrefOf({ kind: "machines", state: null })}"`
    );
    expect(linkTexts(card)).toContain("Machines");
  });

  test("say uptime is unknown from a hub too old to say since when it watched", () => {
    expect(textOf(statsCard(overview(fleet, [], [])))).toContain(
      "Uptime, 30 days–Unknown"
    );
  });

  test("are not drawn while the hub knows no machines", () => {
    expect(statsCard(overview([]))).toBe("");
  });
});

describe("Outages on the Overview", () => {
  test("follows the fleet's charts, naming each machine as a link to its page", () => {
    const html = overview(
      fleet,
      [],
      [{ ...outage("edge-15", 2), until: null }, outage("edge-9", 30)]
    );

    expect(html.indexOf(">Outages</h2>")).toBeGreaterThan(
      html.indexOf("Latency to the hub")
    );

    const panel = outagesPanel(html);
    expect(textOf(panel)).toContain("last 30 days");
    expect(linkTexts(panel)).toEqual(["edge-15", "edge-9"]);
    expect(panel).toContain(
      `href="${hrefOf({ kind: "machine", name: "edge-15", tab: "overview" })}"`
    );
    expect(textOf(panel)).toContain("2h so far");
  });

  test("shows the newest 8 and says how many more there are", () => {
    const many = Array.from({ length: 11 }, (_, i) =>
      outage(`edge-${i + 1}`, (i + 1) * 2)
    );

    const panel = outagesPanel(overview(fleet, [], many));

    expect(linkTexts(panel)).toEqual(
      many.slice(0, 8).map((each) => each.machine)
    );
    expect(textOf(panel)).toContain("3 more outages");
  });

  test("says in one line that there were none", () => {
    expect(textOf(outagesPanel(overview(fleet, [], [])))).toContain(
      "No outages recorded in the last 30 days."
    );
  });

  test("is not drawn for a hub that keeps no outages", () => {
    expect(overview(fleet)).not.toContain(">Outages</h2>");
  });
});

const unclicked = () => {
  throw new Error("nothing is clicked in this test");
};

const controlOf = (current: MachineActionState | null) => ({
  handleCancel: unclicked,
  handleConfirm: unclicked,
  handleTrigger: unclicked,
  name: "edge-9",
  state: current,
  zone: null,
});

const updateHtml = (state: MachineActionState | null) =>
  renderToStaticMarkup(<UpdateView control={controlOf(state)} />);

const updateView = (state: MachineActionState | null) =>
  textOf(updateHtml(state));

describe("Update in Needs a look", () => {
  const updateDone = {
    action: "update",
    message: "Asked edge-9 to update.",
    ok: true,
    phase: "done",
    run: "20261202T102000000Z-new000",
    url: null,
  } satisfies MachineActionState;

  const notice = (eligible: readonly ("pair" | "update")[], showLog = true) =>
    renderToStaticMarkup(
      <ActionNotice
        control={controlOf(updateDone)}
        eligible={eligible}
        showLog={showLog}
      />
    );

  test("cannot be sent twice while the hub is asked", () => {
    expect(updateView({ action: "update", phase: "sending" })).toContain(
      "Updating…Asking edge-9 to update…"
    );
    expect(updateHtml({ action: "update", phase: "sending" })).toContain(
      DISABLED
    );
  });

  test("tells assistive tech the button is busy, and keeps room for both of its words", () => {
    const idle = updateHtml(null);
    const sending = updateHtml({ action: "update", phase: "sending" });

    expect(idle).toContain('aria-busy="false"');
    expect(idle).toContain('data-other="Updating…"');
    expect(sending).toContain('aria-busy="true"');
    expect(sending).toContain('data-other="Update"');
  });

  test("says why it failed and can be tried again", () => {
    const state = {
      action: "update",
      message: "edge-9 refused the update or did not answer.",
      ok: false,
      phase: "done",
      run: null,
      url: null,
    } satisfies MachineActionState;

    expect(updateView(state)).toContain(
      "Updateedge-9 refused the update or did not answer."
    );
    expect(updateHtml(state)).not.toContain(DISABLED);
  });

  test("goes away once the hub takes it, and says what happens next", () => {
    const text = updateView({
      action: "update",
      message:
        "Asked edge-9 to update. Its version changes here within a few minutes.",
      ok: true,
      phase: "done",
      run: null,
      url: null,
    });

    expect(text).not.toContain("Update");
    expect(text).toContain("Asked edge-9 to update.");
  });

  test("an Update answer with a run shows its log under the result", () => {
    const html = renderToStaticMarkup(
      <ActionResult
        name="edge-9"
        onDismiss={() => {}}
        state={{
          action: "update",
          message: "Asked edge-9 to update.",
          ok: true,
          phase: "done",
          run: "20261202T102000000Z-new000",
          url: null,
        }}
      />
    );

    expect(html).toContain('aria-label="Log of the run"');
  });

  test("a run notice stays when Update is no longer eligible and can be closed", () => {
    const html = notice(["pair"]);

    expect(html).toContain("Asked edge-9 to update.");
    expect(html).toContain('aria-label="Log of the run"');
    expect(html).toContain('aria-label="Close log"');
  });

  test("a hidden run notice goes away when Update is no longer eligible", () => {
    expect(notice(["pair"], false)).toBe("");
  });

  test("an eligible Update notice without its log keeps the message", () => {
    const html = notice(["update"], false);

    expect(html).toContain("Asked edge-9 to update.");
    expect(html).not.toContain('aria-label="Log of the run"');
  });

  test("an Update answer without a run does not show a log", () => {
    const html = renderToStaticMarkup(
      <ActionResult
        name="edge-9"
        onDismiss={() => {}}
        state={{
          action: "update",
          message: "Asked edge-9 to update.",
          ok: true,
          phase: "done",
          run: null,
          url: null,
        }}
      />
    );

    expect(html).not.toContain('aria-label="Log of the run"');
  });
});

const CHOSE = {
  agents: ["claude", "grok"],
  apps: [],
  tools: [],
  skills: [],
} satisfies Spec;

const lacking = machine("edge-9", {
  chosen: CHOSE,
  installed: { agents: ["claude"], tools: [] },
  runs: [],
});

const retry = (events: readonly SetupEvent[]) => {
  let state: SetupState = setupStart(reportOf(lacking));

  for (const event of events) {
    state = setupReducer(state, event);
  }

  return renderToStaticMarkup(
    <RetryView
      machine={lacking}
      onRetry={() => {
        throw new Error("nothing is clicked in this test");
      }}
      state={state}
    />
  );
};

const SENDING: SetupEvent = { runs: null, type: "sending" };

describe("Try again in Needs a look", () => {
  test("sends what the machine chose", () => {
    const html = retry([]);

    expect(textOf(html)).toBe("Try again");
    expect(html).not.toContain(DISABLED);
  });

  test("cannot be sent twice while the hub is asked", () => {
    const html = retry([SENDING]);

    expect(textOf(html)).toBe("Applying…Asking edge-9 to change what it has…");
    expect(html).toContain(DISABLED);
  });

  test("says why it failed and can be tried again", () => {
    const html = retry([
      SENDING,
      {
        ok: false,
        run: null,
        sent: CHOSE,
        text: "edge-9 refused the change or did not answer.",
        type: "answered",
      },
    ]);

    expect(textOf(html)).toBe(
      "Try againedge-9 refused the change or did not answer."
    );
    expect(html).not.toContain(DISABLED);
  });

  test("stays off once the hub takes it", () => {
    const html = retry([
      SENDING,
      {
        ok: true,
        run: null,
        sent: CHOSE,
        text: "taken",
        type: "answered",
      },
    ]);

    expect(textOf(html)).toBe("Try againAsked edge-9 to set itself up again.");
    expect(html).toContain(DISABLED);
  });
});
