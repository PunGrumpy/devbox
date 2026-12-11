import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { ActionNotice, ActionResult } from "@/components/actions";
import { RetryView, UpdateView } from "@/components/attention";
import { Overview } from "@/components/pages";
import type { MachineActionState } from "@/lib/actions";
import { attention, worstOf } from "@/lib/attention";
import { latencyBands } from "@/lib/latency";
import { countStates, latencyNote } from "@/lib/machines";
import type { Machine, Outage, Snapshot } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { hrefOf } from "@/lib/route";
import { reportOf, setupReducer, setupStart } from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";
import { DEFAULT_SORT, tableRows } from "@/lib/table";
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

const machinesHead = (html: string) => {
  const from = html.indexOf(">Machines</h2>");

  return html.slice(from, html.indexOf("</div>", from));
};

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
      cloudflare={null}
      counts={countStates(machines)}
      days={new Map()}
      hubKey={null}
      items={items}
      latest={shot.latest.t3}
      machines={machines}
      marks={worstOf(items)}
      now={NOW}
      online={[]}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      outages={outages}
      p50={46}
      rows={tableRows({ machines }, NOW)}
      sort={DEFAULT_SORT}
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

    expect(text).toContain("Needs attention");
    expect(text).toContain("Nothing needs you.");
    expect(text).not.toContain("By urgency");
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

  test("has no Needs attention for a hub with no machines yet", () => {
    const text = textOf(overview([]));

    expect(text).not.toContain("Needs attention");
    expect(text).toContain("No machines yet.");
  });

  test("opens with what needs you, then the machines under their counts, then the fleet's health", () => {
    const text = textOf(overview(fleet));
    const at = (part: string) => text.indexOf(part);

    expect(at("Needs attention")).toBeGreaterThan(-1);
    expect(at("Needs attention")).toBeLessThan(at("Machines2 online1 offline"));
    expect(at("Machines2 online1 offline")).toBeLessThan(at("Fleet health"));
    expect(text).toContain("97.8% uptime");
    expect(text).not.toContain("Refresh");
  });

  test("links each state's count in the Machines head to the list filtered to it", () => {
    const html = overview(fleet);
    const head = machinesHead(html);

    expect(head).toContain(
      `href="${hrefOf({ kind: "machines", state: "online" })}"`
    );
    expect(head).toContain(
      `href="${hrefOf({ kind: "machines", state: "offline" })}"`
    );
    expect(linkTexts(head)).toEqual(["2 online", "1 offline"]);
  });

  test("leaves a state no machine is in out of the Machines head", () => {
    const html = overview([machine("edge-7"), machine("edge-9")]);
    const head = machinesHead(html);

    expect(linkTexts(head)).toEqual(["2 online"]);
    expect(head).not.toContain(
      `href="${hrefOf({ kind: "machines", state: "offline" })}"`
    );
  });

  test("says the fleet's p50 at the head of its latency chart", () => {
    const text = textOf(overview(fleet, [[40, 44, 52, 46]]));

    expect(text).toContain("Latency to the hubp99p95p5046 ms p50");
  });

  test("a row whose one thing to do is to open its own machine has no link of its own, since its heading is one", () => {
    const html = overview(fleet);
    const from = html.indexOf("Offline for 2h");
    const row = html.slice(from, html.indexOf("</li>", from));
    const group = html.slice(html.lastIndexOf("<section", from), from);

    expect(textOf(html)).not.toContain("View machine");
    expect(row).not.toContain("<a ");
    expect(linkTexts(group)).toEqual(["edge-15"]);
    expect(group).toContain(
      `href="${hrefOf({ kind: "machine", name: "edge-15", tab: "overview" })}"`
    );
  });

  test("lists each item as a sentence, grouped by machine, most urgent first", () => {
    const text = textOf(overview(fleet));

    expect(text).toContain("5, 1 urgent");
    expect(text).toContain(
      "Needs you now: Could not change its agents, apps, tools and skills. error: no space left on device"
    );
    expect(text).toContain("Warning: Disk is 86% full. 172 of 200 GiB.");
    expect(text).toContain(
      "Warning: One thing it chose is missing. edge-9 chose Grok Build but does not have it."
    );
    expect(text).toContain(
      "For your information: T3 Code 0.9.4 is out. edge-9 runs 0.9.2."
    );
    expect(text).toContain("Warning: Offline for 2h.");
    expect(text.indexOf("edge-9")).toBeLessThan(text.indexOf("edge-15"));
  });

  test("groups each machine's items in a list of their own under its heading, as many as it shows", () => {
    const html = overview(fleet);

    const section = html.slice(
      html.indexOf("Needs attention"),
      html.lastIndexOf("<section", html.indexOf(">Machines</h2>"))
    );

    const groups = section
      .split("<section")
      .slice(1)
      .map((group) => {
        const label = /aria-labelledby="(?<id>[^"]+)"/u.exec(group)?.groups?.id;

        return {
          heading:
            /<h3[^>]*id="(?<id>[^"]+)"/u.exec(group)?.groups?.id === label,
          items: group.split("<li").length - 1,
          shown: Number(
            group.slice(0, group.indexOf("</span></h3>")).split(">").at(-1)
          ),
        };
      });

    expect(groups).toEqual([
      { heading: true, items: 4, shown: 4 },
      { heading: true, items: 1, shown: 1 },
    ]);
    expect(section.split("<li").length - 1).toBe(5);
  });

  test("starts grouped by machine, with a switch to order by urgency", () => {
    const html = overview(fleet);

    expect(html).toMatch(
      /role="radio"[^>]*aria-checked="true"[^>]*>By machine/u
    );
    expect(html).toMatch(
      /role="radio"[^>]*aria-checked="false"[^>]*>By urgency/u
    );
  });

  test("marks the rows of machines that need you", () => {
    const names: (string | undefined)[] = [];

    new HTMLRewriter()
      .on("a[data-row]", {
        element: (element) => {
          names.push(element.getAttribute("aria-label") ?? undefined);
        },
      })
      .transform(overview(fleet));

    expect(names).toEqual([
      "edge-7",
      "edge-9, needs you now, Could not change its agents, apps, tools and skills, missing one thing it chose",
      "edge-15, warning, Offline for 2h",
    ]);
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

  test("come first in a live Overview panel, above Needs attention, each a label, a value and a line under it", () => {
    const html = overview(fleet, [], [outage("edge-9", 30)], watched);
    const card = statsCard(html);

    expect(html.indexOf(">Overview</h2>")).toBeLessThan(
      html.indexOf("Needs attention")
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
  renderToStaticMarkup(<UpdateView control={controlOf(state)} place="" />);

const updateView = (state: MachineActionState | null) =>
  textOf(updateHtml(state));

describe("Update in Needs attention", () => {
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
      place=""
      state={state}
    />
  );
};

const SENDING: SetupEvent = { runs: null, type: "sending" };

describe("Try again in Needs attention", () => {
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
