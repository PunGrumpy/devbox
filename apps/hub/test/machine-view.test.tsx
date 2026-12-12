import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { FleetActivity } from "@/components/activity";
import { useMachineControls } from "@/components/machine-card";
import {
  MachineActions,
  MachineTop,
  MachineView,
} from "@/components/machine-view";
import { attention } from "@/lib/attention";
import { latencyBands } from "@/lib/latency";
import { bars, latencyNote } from "@/lib/machines";
import type {
  Cloudflare,
  Host,
  Machine,
  Outage,
  Run,
  Snapshot,
} from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { MACHINE_TABS } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { chosenSpec, reportOf, setupReducer, setupStart } from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";
import { tableRows } from "@/lib/table";
import { machineUsage } from "@/lib/usage";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const LATEST = "0.9.4";

const t3 = (over: Partial<NonNullable<Machine["t3"]>> = {}) => ({
  environmentId: "env-1",
  label: "T3 Code",
  latencyMs: 40,
  link: null,
  url: "https://edge-7.tail1234.ts.net:3773",
  version: LATEST,
  ...over,
});

const tailscale = (lastSeen: string | null = null) => ({
  dns: "edge-7.tail1234.ts.net",
  ip: "tailscale-ip-21",
  online: lastSeen === null,
  os: "linux",
  lastSeen,
});

const machine = (over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: { agents: ["claude"], apps: ["t3"], tools: ["node"], skills: [] },
    devbox: null,
    here: false,
    installed: { agents: ["claude"], tools: ["node"] },
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: [],
    spoke: "trusted",
    state: "online",
    t3: t3(),
    tailscale: tailscale(),
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const run = (over: Partial<Run> = {}) =>
  ({
    endedAt: "2026-12-02T09:48:00Z",
    id: "20261202T094600000Z-aaa",
    startedAt: "2026-12-02T09:46:00Z",
    status: "ok",
    tail: [],
    what: "apply",
    ...over,
  }) satisfies Run;

interface Heard {
  cloudflare?: Cloudflare | null;
  latency?: readonly (number | null)[];
  looping?: Snapshot["looping"];
  outages?: readonly Outage[];
  states?: string;
  watched?: Snapshot["watched"];
}

const snapshot = (
  m: Machine,
  {
    cloudflare = null,
    latency = [],
    looping = {},
    outages,
    states = "",
    watched,
  }: Heard = {}
) =>
  ({
    enroll: false,
    generatedAt: "2026-12-02T10:00:00Z",
    history: {
      latency: latency.length === 0 ? {} : { [m.name]: [...latency] },
      vitals: {},
      sampleSeconds: 60,
      startedAt: "2026-12-01T10:00:00Z",
      states: states === "" ? {} : { [m.name]: states },
    },
    key: "hub-key-1",
    latest: { t3: LATEST },
    machines: [m],
    outages: outages === undefined ? undefined : [...outages],
    tailscale: true,
    cloudflare,
    looping,
    watched,
  }) satisfies Snapshot;

const page = (shot: Snapshot, tab: MachineTab = "overview") => {
  const [m = machine()] = shot.machines;
  const [row] = tableRows(shot, NOW);
  const samples = shot.history.latency[m.name] ?? [];

  return renderToStaticMarkup(
    <MachineView
      bands={latencyBands([samples], 60)}
      barReadouts={[]}
      bars={bars(shot.history.states[m.name] ?? "", 60)}
      cloudflare={shot.cloudflare}
      held={row?.held}
      hubKey="hub-key-1"
      items={attention(shot, NOW)}
      latency={{
        percentiles: null,
        readouts: [],
      }}
      latencyNote={latencyNote(shot.history, [m.name])}
      latest={LATEST}
      layout={(actions, content) => (
        <>
          <div data-slot="actions">{actions}</div>
          {content}
        </>
      )}
      machine={m}
      month={row?.month}
      now={NOW}
      outages={shot.outages}
      tab={tab}
      uptime={null}
      usage={machineUsage(shot, m.name)}
    />
  );
};

const view = (
  m: Machine,
  tab: MachineTab = "overview",
  cloudflare: Cloudflare | null = null,
  states = "",
  outages?: readonly Outage[],
  watched?: Snapshot["watched"]
) => page(snapshot(m, { cloudflare, outages, states, watched }), tab);

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const headerOf = (html: string) =>
  html.slice(html.indexOf("<header"), html.indexOf("</header>"));

const elementsOf = (html: string, selector: string) => {
  const found: { attributes: Map<string, string>; text: string }[] = [];

  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        found.push({ attributes: new Map(element.attributes), text: "" });
      },
      text: ({ text }) => {
        const last = found.at(-1);

        if (last !== undefined) {
          last.text += text;
        }
      },
    })
    .transform(html);

  return found;
};

const summaryOf = (html: string) => {
  const panel = html.slice(
    html.indexOf(">Summary</h2>"),
    html.indexOf(">Live</h2>")
  );

  const terms = elementsOf(panel, "dt").map(({ text }) => text);

  return new Map(
    elementsOf(panel, "dd").map(({ text }, index) => [
      terms[index] ?? "",
      textOf(text),
    ])
  );
};

const asideOf = (html: string) =>
  textOf(html.slice(html.indexOf("<aside"), html.indexOf("</aside>")));

const attributesOf = (html: string, role: string) =>
  elementsOf(html, `[role="${role}"]`).map(({ attributes }) => attributes);

const topBarOf = (html: string) =>
  html.slice(html.indexOf('data-slot="actions"'), html.indexOf("<h1"));

const actionsOf = (html: string) =>
  elementsOf(topBarOf(html), "button, a").map(
    ({ attributes, text }) => attributes.get("aria-label") ?? text
  );

const menuOf = (html: string) =>
  elementsOf(topBarOf(html), '[role="menuitem"]').map(({ text }) => text);

const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

interface TopProps {
  m: Machine;
  setup: SetupState;
  stuck: boolean;
}

const Top = ({ m, setup, stuck }: TopProps) => {
  const controls = useMachineControls(m, LATEST, null);

  return (
    <>
      <MachineActions controls={controls} machine={m} stuck={stuck} />
      <MachineTop
        controls={controls}
        idBase="m"
        machine={m}
        now={NOW}
        setup={setup}
        stuck={stuck}
        tab="overview"
      />
    </>
  );
};

const top = (
  m: Machine,
  stuck: boolean,
  setup: SetupState = setupStart(reportOf(m))
) => renderToStaticMarkup(<Top m={m} setup={setup} stuck={stuck} />);

const after = (m: Machine, events: readonly SetupEvent[]) => {
  let state: SetupState = setupStart(reportOf(m));

  for (const event of events) {
    state = setupReducer(state, event);
  }

  return state;
};

const SPEC: Spec = {
  agents: ["claude"],
  apps: [],
  tools: ["node", "go"],
  skills: [],
};

const answered = (ok: boolean) =>
  ({ ok, run: null, sent: SPEC, text: "", type: "answered" }) as const;

const reachableLinks = (html: string) => {
  const links: string[] = [];
  const open: { inert: boolean; link: number | null }[] = [];

  new HTMLRewriter()
    .on("*", {
      element: (element) => {
        const inert =
          element.hasAttribute("inert") || open.at(-1)?.inert === true;

        const link =
          element.tagName === "a" && !inert ? links.push("") - 1 : null;

        if (element.canHaveContent) {
          open.push({ inert, link });
          element.onEndTag(() => {
            open.pop();
          });
        }
      },
    })
    .onDocument({
      text: ({ text }) => {
        for (const { link } of open) {
          if (link !== null) {
            links[link] += text;
          }
        }
      },
    })
    .transform(html);

  return links;
};

describe("a machine's header", () => {
  test("names the machine and says what state it is really in", () => {
    const cases = [
      [machine(), "Online"],
      [machine({ state: "online", t3: null }), "Online"],
      [
        machine({
          state: "offline",
          tailscale: tailscale("2026-12-02T08:00:00Z"),
        }),
        "Offline2h ago",
      ],
      [machine({ runs: [run({ status: "running" })] }), "Setting up…"],
      [machine({ settingUp: true }), "Setting up…"],
    ] as const;

    for (const [m, words] of cases) {
      const header = textOf(headerOf(view(m)));

      expect(header).toStartWith(`edge-7${words}`);
    }
  });

  test("says where it runs and what it runs as far as devboxd or Tailscale tell, and nothing it does not know", () => {
    const host: Host = {
      disks: [],
      hardware: { product: "Droplet", vendor: "DigitalOcean" },
      ops: [],
      os: { id: "ubuntu", name: "Ubuntu", version: "24.04" },
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T09:59:30Z",
      root: true,
      services: [],
      swap: null,
      updates: null,
    };

    const read = textOf(headerOf(view(machine({ host }))));
    const told = textOf(headerOf(view(machine())));
    const unknown = textOf(headerOf(view(machine({ tailscale: null }))));

    expect(read).toContain("Runs on DigitalOcean");
    expect(read).toContain("Runs Ubuntu 24.04");
    expect(told).not.toContain("Runs on");
    expect(told).toContain("Runs Linux");
    expect(unknown).not.toContain("Runs");
  });

  test("leaves the addresses to the Summary, which offers each to copy, and the public one once published", () => {
    const html = view(
      machine({ tunnel: { url: "https://t3-edge-7.example.com" } }),
      "overview",
      CLOUDFLARE
    );

    const summary = summaryOf(html);

    expect(textOf(headerOf(html))).not.toContain("tail1234");
    expect(summary.get("Address")).toBe("tailscale-ip-21");
    expect(summary.get("Tailnet name")).toBe("edge-7.tail1234.ts.net");
    expect(summary.get("Public at")).toBe("https://t3-edge-7.example.com");
    expect(
      elementsOf(html, "dd button").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual([
      "Copy tailscale-ip-21",
      "Copy edge-7.tail1234.ts.net",
      "Copy https://t3-edge-7.example.com",
    ]);
  });

  test("keeps each action that can run in one menu in the top bar, before Open T3 Code", () => {
    const MORE = "More actions for edge-7";

    const outdated = view(
      machine({ t3: t3({ version: "0.9.2" }) }),
      "overview",
      CLOUDFLARE
    );

    const published = view(
      machine({ tunnel: { url: "https://t3-edge-7.example.com" } }),
      "overview",
      CLOUDFLARE
    );

    expect(actionsOf(view(machine()))).toEqual([MORE, "Open T3 Code"]);
    expect(menuOf(view(machine()))).toEqual(["Pair this device"]);
    expect(actionsOf(outdated)).toEqual([MORE, "Open T3 Code"]);
    expect(menuOf(outdated)).toEqual(["Update", "Pair this device", "Publish"]);
    expect(menuOf(published)).toEqual(["Pair this device", "Unpublish"]);
  });

  test("shows no menu for a machine with nothing to do", () => {
    const untrusted = view(
      machine({ spoke: "untrusted", t3: t3({ version: "0.9.2" }) })
    );

    const offline = view(
      machine({
        state: "offline",
        t3: null,
        tailscale: tailscale("2026-12-02T08:00:00Z"),
      })
    );

    expect(actionsOf(untrusted)).toEqual(["Open T3 Code"]);
    expect(menuOf(untrusted)).toEqual([]);
    expect(actionsOf(offline)).toEqual([]);
    expect(menuOf(offline)).toEqual([]);
  });

  test("keeps Open T3 Code a link to the machine's T3 Code, last in the top bar", () => {
    const links = elementsOf(topBarOf(view(machine())), "a");

    expect(links.at(-1)?.text).toBe("Open T3 Code");
    expect(links.at(-1)?.attributes.get("href")).toBe(
      "https://edge-7.tail1234.ts.net:3773"
    );
  });
});

describe("Open T3 Code", () => {
  test("can be reached once, whether the top bar shows or the bar that stands in for the header", () => {
    for (const stuck of [false, true]) {
      expect(
        reachableLinks(top(machine(), stuck)).filter((name) =>
          name.startsWith("Open")
        )
      ).toEqual(["Open T3 Code"]);
    }
  });
});

describe("a machine's tabs", () => {
  test("are a tab list with the chosen tab alone in the Tab order", () => {
    for (const tab of MACHINE_TABS) {
      const tabs = attributesOf(view(machine(), tab), "tab");

      expect(tabs.map((attrs) => attrs.get("href"))).toEqual([
        "#/machines/edge-7",
        "#/machines/edge-7/services",
        "#/machines/edge-7/processes",
        "#/machines/edge-7/network",
        "#/machines/edge-7/updates",
        "#/machines/edge-7/logs",
        "#/machines/edge-7/workspace",
        "#/machines/edge-7/activity",
      ]);
      expect(
        tabs.map((attrs) => [
          attrs.get("data-tab"),
          attrs.get("aria-selected"),
          attrs.get("tabindex"),
        ])
      ).toEqual(
        MACHINE_TABS.map((key) =>
          key === tab ? [key, "true", "0"] : [key, "false", "-1"]
        )
      );
    }
  });

  test("label each panel by its tab, and show only the chosen one", () => {
    const html = view(machine(), "workspace");
    const tabs = attributesOf(html, "tab");
    const panels = attributesOf(html, "tabpanel");

    expect(panels).toHaveLength(MACHINE_TABS.length);

    for (const [at, panel] of panels.entries()) {
      expect(panel.get("aria-labelledby")).toBe(tabs[at]?.get("id") ?? "");
      expect(tabs[at]?.get("aria-controls")).toBe(panel.get("id") ?? "");
      expect(panel.has("hidden")).toBe(MACHINE_TABS[at] !== "workspace");
    }
  });

  test("keep Workspace in the page while another tab shows, so its ticks are there on the way back", () => {
    for (const tab of ["overview", "activity"] as const) {
      const html = view(machine(), tab);

      const [tag = ""] =
        /<section [^>]*-workspace-panel"[^>]*>/u.exec(html) ?? [];

      const [own = ""] = html
        .slice(html.indexOf(tag) + tag.length)
        .split('role="tabpanel"');

      expect(tag).toContain('hidden=""');
      expect(own).toContain("<form");
      expect(own).toMatch(
        /<button aria-pressed="true"[^>]*>(?:(?!<\/button>)[^])*Claude Code/u
      );
    }
  });

  test("Workspace says how many things the machine chose and lacks", () => {
    const tabs = textOf(
      view(machine({ installed: { agents: [], tools: [] } }))
    );

    expect(tabs).toContain("Workspace, 2 missing");
  });

  test("Workspace says when a change is being applied, and when the last one failed, from any tab", () => {
    const m = machine();
    const sending: SetupEvent = { runs: m.runs, type: "sending" };

    const cases: [readonly SetupEvent[], string][] = [
      [[sending], "Workspace, a change is being applied"],
      [[sending, answered(true)], "Workspace, a change is being applied"],
      [[sending, answered(false)], "Workspace, the last change failed"],
      [
        [
          sending,
          answered(true),
          {
            chosen: chosenSpec(m),
            runs: [run({ status: "failed" })],
            type: "reported",
          },
        ],
        "Workspace, the last change failed",
      ],
      [[], "Workspace"],
    ];

    for (const [events, name] of cases) {
      const tabs = elementsOf(top(m, false, after(m, events)), '[role="tab"]');

      expect(tabs.map(({ text }) => text)).toEqual([
        "Overview",
        "Services",
        "Processes",
        "Network",
        "Updates",
        "Logs",
        name,
        "Activity",
      ]);
    }
  });

  test("Activity says when the last run failed", () => {
    const html = view(machine({ runs: [run({ status: "failed" })] }));

    expect(textOf(html)).toContain("Activity, the last run failed");
  });

  test("Activity says why a machine shows no runs, in the same words as the fleet's Activity page", () => {
    const vitals = {
      cpu: null,
      disk: { total: 100, used: 40 },
      load: 0.2,
      memory: { total: 100, used: 30 },
      network: null,
    };

    const silent = [
      [
        machine({
          runs: null,
          spoke: null,
          state: "offline",
          t3: null,
          tailscale: tailscale("2026-12-01T10:00:00Z"),
        }),
        "edge-7 is offline, and the hub has no runs for a machine it cannot reach.",
      ],
      [
        machine({ runs: null, spoke: null, state: "online", t3: null }),
        "The hub has heard from no devbox spoke on edge-7, so it has none of its runs.",
      ],
      [
        machine({ runs: null, spoke: null, vitals }),
        "edge-7 runs an older devbox that reports no runs.",
      ],
    ] as const;

    for (const [m, sentence] of silent) {
      const fleet = renderToStaticMarkup(
        <FleetActivity filter={{ status: "all" }} machines={[m]} now={NOW} />
      );

      expect(textOf(view(m, "activity"))).toContain(sentence);
      expect(textOf(fleet)).toContain(sentence);
    }
  });
});

const VITALS_SINCE = (bootedAt: string) => ({
  bootedAt,
  cpu: null,
  disk: { total: 100, used: 40 },
  load: 0.2,
  memory: { total: 100, used: 30 },
  network: null,
});

describe("a machine's header", () => {
  test("says how long the machine has been up beside its state, whatever runs on it", () => {
    const ready = textOf(
      view(machine({ vitals: VITALS_SINCE("2026-11-20T10:00:00Z") }))
    );

    const without = textOf(
      view(
        machine({
          chosen: { agents: [], apps: [], tools: [], skills: [] },
          state: "online",
          t3: null,
          vitals: VITALS_SINCE("2026-12-02T07:00:00Z"),
        })
      )
    );

    expect(ready).toContain("OnlineUp 12d");
    expect(without).toContain("OnlineUp 3h");
  });

  test("says nothing of uptime for a machine whose spoke does not say when it booted, or that is offline", () => {
    const silent = textOf(headerOf(view(machine())));

    const offline = textOf(
      headerOf(
        view(
          machine({
            state: "offline",
            t3: null,
            tailscale: tailscale("2026-12-02T08:00:00Z"),
            vitals: VITALS_SINCE("2026-11-20T10:00:00Z"),
          })
        )
      )
    );

    expect(silent).not.toContain("Up ");
    expect(offline).not.toContain("Up 12d");
  });
});

const failing = (unit: string) => ({
  unit,
  active: "failed",
  description: "",
  restarts: 0,
  since: null,
  sub: "failed",
});

describe("a machine's Overview", () => {
  test("starts with what needs you on this machine, then what it is, its readings, its charts and its apps", () => {
    const html = view(
      machine({
        apps: [{ id: "board", running: true, version: "0.2.0" }],
        installed: { agents: ["claude"], tools: [] },
        runs: [run({ status: "failed", tail: ["error: no space left"] })],
        vitals: READINGS,
      })
    );

    const order = [
      ">Needs a look<",
      ">Summary</h2>",
      ">Live</h2>",
      ">Units</h2>",
      ">Storage</h2>",
      ">Usage</h2>",
      ">Uptime</h2>",
      ">Latency to the hub</h2>",
      ">Apps</h2>",
      "<aside",
    ].map((heading) => html.indexOf(heading));

    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  test("before the hub has a sample, says so in both charts, which agree with T3 Code's answer in the Summary", () => {
    const html = view(machine());
    const text = textOf(html);

    expect(sectionOf(html, ">Uptime</h2>")).toContain("No history yet.");
    expect(text).toContain("Latency to the hubNo history yet.");
    expect(text).not.toContain("p99p95p50");
    expect(text).not.toContain("Offline for the last 24 hours");
    expect(summaryOf(html).get("T3 Code")).toBe("0.9.4 · 40 ms");
  });

  test("before the hub has a day of samples, shows the latest latency, which a hub too old to time the machine gives as T3 Code's answer time", () => {
    expect(asideOf(view(machine()))).toContain("40 ms to the hub, latest");
  });

  test("shows the machine's own latency, not T3 Code's answer time, while the Summary still says how fast T3 Code answered", () => {
    const html = view(machine({ latencyMs: 12.4 }));

    expect(asideOf(html)).toContain("12 ms to the hub, latest");
    expect(summaryOf(html).get("T3 Code")).toBe("0.9.4 · 40 ms");
  });

  test("shows the latency of a machine without T3 Code", () => {
    const html = view(
      machine({
        chosen: { agents: [], apps: [], tools: [], skills: [] },
        latencyMs: 23,
        state: "online",
        t3: null,
      })
    );

    expect(asideOf(html)).toContain("23 ms to the hub, latest");
    expect(summaryOf(html).get("T3 Code")).toBe("Set up without it");
  });

  test("shows no latency for a machine nothing timed", () => {
    const html = view(machine({ state: "online", t3: null }));

    expect(asideOf(html)).not.toContain("to the hub");
  });

  test("shows no latency for an offline machine, though its hub once timed it", () => {
    const html = view(machine({ latencyMs: 30, state: "offline", t3: null }));

    expect(asideOf(html)).not.toContain("to the hub");
  });

  test("with samples that are all offline, draws the state and says nothing was timed", () => {
    const text = textOf(
      view(machine({ state: "offline", t3: null }), "overview", null, "0")
    );

    expect(text).not.toContain("No history yet");
    expect(text).toContain(
      "Offline for the last 24 hours, so nothing was timed."
    );
  });

  test("with samples online and no time in them, says nothing timed it, and why that can be", () => {
    const text = textOf(
      view(machine({ state: "online", t3: null }), "overview", null, "1")
    );

    expect(text).toContain(
      "Online in the last 24 hours, but nothing timed how long it takes to reach the hub."
    );
  });

  test("with T3 Code answering only through its link and nothing timing the machine, says why it has no latency, as the Summary says T3 Code answers", () => {
    const linked = machine({
      t3: {
        environmentId: "env-1",
        label: "T3 Code",
        latencyMs: null,
        link: {
          access: "full-access",
          expiresAt: "2026-12-09T10:00:00Z",
          status: "reachable",
          urls: [],
        },
        url: null,
        version: null,
      },
    });

    const html = view(linked, "overview", null, "1".repeat(30));
    const text = textOf(html);

    expect(summaryOf(html).get("T3 Code")).toBe("Answers through its link");
    expect(text).toContain(
      "A machine on a devbox too old to time its hub, or reached only through a T3 Code link, has no latency."
    );
    expect(text).not.toContain("Offline for the last 24 hours");
  });

  test("lists Rex with its sessions and no link to the address a spoke sends, which serves no page", () => {
    const sent = {
      address: "https://edge-7-rex.tail1234.ts.net",
      dnsName: "edge-7-rex.tail1234.ts.net",
      sessions: [{ id: "s1", label: "api", programs: [] }],
      startedAt: "2026-12-02T09:00:00Z",
      version: "0.1.0",
    };

    const html = view(
      machine({
        apps: [{ id: "rex", running: true, version: "0.1.0" }],
        rex: sent,
      })
    );

    expect(textOf(html)).toContain("Rex0.1.0Running, 1 session");
    expect(textOf(html)).not.toContain("Open Rex");
    expect(
      elementsOf(html, "a").map(({ attributes }) => attributes.get("href"))
    ).not.toContain("https://edge-7-rex.tail1234.ts.net");
  });

  test("has no Needs a look when nothing needs you", () => {
    expect(textOf(view(machine()))).not.toContain("Needs a look");
  });

  test("sends a failed run to Activity, and a machine that does not trust this hub to Workspace", () => {
    const html = view(
      machine({
        installed: { agents: ["claude"], tools: [] },
        runs: [run({ status: "failed" })],
        spoke: "untrusted",
      })
    );

    const linked = (href: string) =>
      elementsOf(html, `a[href="${href}"]`).map(({ text }) => text);

    expect(linked("#/machines/edge-7/activity")).toContain("View log");
    expect(linked("#/machines/edge-7/workspace")).toContain("Show how");
    expect(textOf(html)).not.toContain("View machine");
  });

  test("puts its latency legend after the title, and no p50 when the hub has none for the day", () => {
    const text = textOf(
      page(snapshot(machine(), { latency: [40, 44, 52, 46] }))
    );

    expect(text).toContain("Latency to the hubp99p95p50");
    expect(text).not.toContain("ms p50");
  });

  test("holds what its devboxd raises in the same Needs a look, most urgent first, each leading to its tab", () => {
    const html = view(
      machine({
        host: {
          disks: [],
          ops: [],
          ports: [],
          processes: [],
          receivedAt: "2026-12-02T09:59:30Z",
          root: true,
          services: [failing("nginx.service"), failing("backup.service")],
          swap: null,
          updates: {
            checkedAt: "2026-12-02T09:00:00Z",
            pending: 2,
            rebootRequired: true,
            security: 0,
          },
        },
        spoke: "untrusted",
      })
    );

    const text = textOf(html);
    const at = (part: string) => text.indexOf(part);

    expect(text).toContain("Needs a look3, 1 urgent");
    expect(text).toContain(
      "Needs you now: 2 services failed.backup.service, nginx.service"
    );
    expect(at("2 services failed.")).toBeLessThan(
      at("Waits for a reboot to finish its updates.")
    );
    expect(at("Waits for a reboot to finish its updates.")).toBeLessThan(
      at("Does not trust this hub")
    );
    expect(
      elementsOf(html, 'a[href="#/machines/edge-7/services"]').map(
        ({ text: label }) => label
      )
    ).toContain("View services");
    expect(
      elementsOf(html, 'a[href="#/machines/edge-7/updates"]').map(
        ({ text: label }) => label
      )
    ).toContain("View updates");
  });

  test("says which unit keeps restarting when the hub says one does", () => {
    const html = page(
      snapshot(machine(), { looping: { "edge-7": ["t3code.service"] } })
    );

    expect(textOf(html)).toContain("Needs a look");
    expect(textOf(html)).toContain("t3code.service keeps restarting.");
  });

  test("leads nowhere it already is", () => {
    const html = view(
      machine({
        state: "offline",
        tailscale: tailscale("2026-12-02T08:00:00Z"),
      })
    );

    expect(textOf(html)).toContain("Offline for 2h");
    expect(html).not.toContain("View machine");
  });
});

const WATCHED = { "edge-7": "2026-10-20T10:00:00Z" };

const ENDED = {
  machine: "edge-7",
  since: "2026-12-01T06:00:00Z",
  until: "2026-12-01T07:00:00Z",
};

const sectionOf = (html: string, start: string) => {
  const from = html.lastIndexOf("<section", html.indexOf(start));

  return textOf(html.slice(from, html.indexOf("</section>", from)));
};

const outagesOf = (html: string) => {
  const uptime = html.slice(html.indexOf(">Uptime</h2>"));

  return uptime.slice(uptime.indexOf("<ol"), uptime.indexOf("</ol>") + 5);
};

describe("a machine's Uptime", () => {
  test("says how long it has been online in its head, and its share up and outages over 30 days", () => {
    const uptime = sectionOf(
      view(machine(), "overview", null, "", [ENDED], WATCHED),
      ">Uptime</h2>"
    );

    expect(uptime).toStartWith("UptimeOnline for 27h");
    expect(uptime).toContain("Last 30 days99.86% up, 1 outage");
  });

  test("says how long an offline one has been offline, and no outages in words", () => {
    const offline = sectionOf(
      view(
        machine({ state: "offline" }),
        "overview",
        null,
        "",
        [{ machine: "edge-7", since: "2026-12-02T05:00:00Z", until: null }],
        WATCHED
      ),
      ">Uptime</h2>"
    );

    expect(offline).toStartWith("UptimeOffline for 5h");
    expect(
      sectionOf(
        view(machine(), "overview", null, "", [], WATCHED),
        ">Uptime</h2>"
      )
    ).toContain("Last 30 days100% up, no outages");
  });

  test("leaves out the 30 days a hub too old to say since when it watched cannot give, never writing them as unknown", () => {
    const uptime = sectionOf(
      view(machine(), "overview", null, "", [ENDED]),
      ">Uptime</h2>"
    );

    expect(uptime).not.toContain("Last 30 days");
    expect(uptime).not.toContain("Unknown");
    expect(uptime).not.toContain("–");
  });

  test("draws its last 30 days a bar a day, then its last 24 hours, then its outages", () => {
    const html = view(machine(), "overview", null, "1", [ENDED], WATCHED);
    const uptime = sectionOf(html, ">Uptime</h2>");
    const at = (part: string) => uptime.indexOf(part);

    expect(at("Last 30 days")).toBeLessThan(at("30 days ago"));
    expect(at("30 days ago")).toBeLessThan(at("Today"));
    expect(at("Today")).toBeLessThan(at("Last 24 hours"));
    expect(at("Last 24 hours")).toBeLessThan(at("24 hours ago"));
    expect(at("24 hours ago")).toBeLessThan(at("Now"));
    expect(at("Now")).toBeLessThan(at("1h"));
  });
});

describe("a machine's outages", () => {
  test("sit in its Uptime, ahead of its latency, and list only its own, without its name", () => {
    const html = view(machine(), "overview", null, "", [
      {
        machine: "EDGE-7",
        since: "2026-12-02T07:00:00Z",
        until: null,
      },
      {
        machine: "edge-8",
        since: "2026-12-02T06:00:00Z",
        until: "2026-12-02T06:30:00Z",
      },
      {
        machine: "edge-7",
        since: "2026-12-01T06:00:00Z",
        until: "2026-12-01T07:00:00Z",
      },
    ]);

    const list = outagesOf(html);

    expect(html.indexOf(list)).toBeGreaterThan(html.indexOf(">Uptime</h2>"));
    expect(html.indexOf(list)).toBeLessThan(
      html.indexOf(">Latency to the hub</h2>")
    );

    const lines = textOf(list);
    expect(lines).toContain("3h so far");
    expect(lines).toContain("1h");
    expect(lines).not.toContain("30m");
    expect(lines).not.toContain("edge-");
    expect(lines).not.toContain("EDGE-");
  });

  test("say in one line that there were none", () => {
    expect(
      sectionOf(view(machine(), "overview", null, "", []), ">Uptime</h2>")
    ).toContain("No outages recorded in the last 30 days.");
  });

  test("are not drawn for a hub that keeps no outages", () => {
    const uptime = sectionOf(view(machine()), ">Uptime</h2>");

    expect(uptime).not.toContain("No outages recorded");
    expect(outagesOf(view(machine()))).toBe("");
  });
});

const GB = 1024 ** 3;

const READINGS = {
  cpu: 42.5,
  disk: { total: 466 * GB, used: 196 * GB },
  load: 0.3,
  memory: { total: 32 * GB, used: 17 * GB },
  network: { received: 12_400_000, sent: 3_100_000 },
};

const panelOf = (html: string, title: string) => {
  const start = html.indexOf(`>${title}</h2>`) + 1;
  const end = html.indexOf("<section", start);

  return html.slice(start, end === -1 ? undefined : end);
};

const said = (html: string) => textOf(html).replaceAll("&#x27;", "'");

const metersOf = (whole: string, part: "aside" | "panels" = "panels") => {
  const html =
    part === "aside"
      ? whole.slice(whole.indexOf("<aside"))
      : whole.slice(0, whole.indexOf("<aside"));

  return elementsOf(html, '[role="meter"]').map(({ attributes }) => {
    const label = attributes.get("aria-labelledby") ?? "";

    return [
      textOf(elementsOf(html, `[id="${label}"]`)[0]?.text ?? ""),
      attributes.get("aria-valuetext"),
    ];
  });
};

describe("a machine's Summary", () => {
  test("says what the machine is, how big, where, and what its daemon runs", () => {
    const summary = summaryOf(
      view(
        machine({
          devbox: { commit: "ac202d2f00d", version: "0.1.0" },
          vitals: {
            ...VITALS_SINCE("2026-11-20T10:00:00Z"),
            cores: 8,
            memory: { total: 30 * GB, used: 9 * GB },
          },
        })
      )
    );

    expect([...summary]).toEqual([
      ["System", "Linux · VM"],
      ["Size", "8 cores · 30 GiB"],
      ["Address", "tailscale-ip-21"],
      ["Tailnet name", "edge-7.tail1234.ts.net"],
      ["devbox", "0.1.0 · ac202d2"],
      ["Up for", "12d"],
      ["T3 Code", "0.9.4 · 40 ms"],
    ]);
  });

  test("gives the memory alone when the daemon does not count cores, and leaves out what it does not say", () => {
    const html = view(
      machine({
        vitals: {
          ...VITALS_SINCE("2026-11-20T10:00:00Z"),
          memory: { total: 16 * GB, used: GB },
        },
      })
    );

    expect(summaryOf(html).get("Size")).toBe("16 GiB");
    expect(summaryOf(html).has("devbox")).toBe(false);
    expect(summaryOf(view(machine())).has("Size")).toBe(false);
  });

  test("leaves to the aside whether the machine's devbox trusts this hub, with or without its version", () => {
    const untrusted = view(machine({ spoke: "untrusted" }));

    const known = view(
      machine({
        devbox: { commit: null, version: "0.1.0" },
        spoke: "untrusted",
      })
    );

    expect(summaryOf(untrusted).has("devbox")).toBe(false);
    expect(asideOf(untrusted)).toContain("does not trust this hub");
    expect(summaryOf(known).get("devbox")).toBe("0.1.0");
    expect(asideOf(known)).toContain("devbox 0.1.0 does not trust this hub");
  });

  test("names a system once when its OS and its kind are the same word", () => {
    expect(
      summaryOf(
        view(
          machine({
            kind: "windows",
            tailscale: { ...tailscale(), os: "windows" },
          })
        )
      ).get("System")
    ).toBe("Windows");
  });
});

const unitsOf = (units: Machine["units"]) =>
  elementsOf(panelOf(view(machine({ units })), "Units"), "li").map(
    ({ text }) => text
  );

describe("a machine's Units", () => {
  test("lists each unit devbox keeps running with how it stands, and its restarts when it has any", () => {
    const html = view(
      machine({
        units: [
          { active: "active", restarts: 0, unit: "t3code.service" },
          { active: "failed", restarts: 3, unit: "rex.service" },
          { active: "activating", restarts: 1, unit: "devbox-board.service" },
        ],
      })
    );

    expect(textOf(panelOf(html, "Units"))).toStartWith("Units3");
    expect(
      elementsOf(panelOf(html, "Units"), "li").map(({ text }) => text)
    ).toEqual([
      "t3code.serviceactive",
      "rex.servicefailed3 restarts",
      "devbox-board.serviceactivating1 restart",
    ]);
  });

  test("says so in one line when the daemon does not say, or the machine has no units", () => {
    expect(unitsOf(null)).toEqual([]);
    expect(unitsOf([])).toEqual([]);
    expect(said(panelOf(view(machine({ units: null })), "Units"))).toBe(
      "UnitsThis machine's daemon does not say which units it runs."
    );
    expect(said(panelOf(view(machine({ units: [] })), "Units"))).toBe(
      "UnitsThis machine has no systemd units."
    );
  });
});

describe("a machine's Live readings", () => {
  test("draws CPU and memory as rings that read as they look, then load and network, and the disk in Storage", () => {
    const html = view(machine({ vitals: READINGS }));
    const live = textOf(panelOf(html, "Live"));

    expect(metersOf(html)).toEqual([
      ["CPU", "43%"],
      ["Memory", "17 of 32 GiB, 53%"],
      ["Home directory", "196 of 466 GiB, 42%"],
    ]);
    expect(metersOf(html, "aside")).toEqual([
      ["CPU", "43%"],
      ["Memory", "17 of 32 GiB, 53%"],
      ["Disk", "196 of 466 GiB, 42%"],
    ]);
    expect(live).toContain("Network in12 MB/s");
    expect(live).toContain("Network out3.1 MB/s");
    expect(live).toContain("Load30%");
    expect(live).not.toContain("Disk");
    expect(textOf(panelOf(html, "Storage"))).toStartWith(
      "Storage196 / 466 GiB"
    );
  });

  test("says a worrying reading's level in words, and leaves out what an older daemon does not report", () => {
    const html = view(
      machine({
        vitals: {
          ...READINGS,
          cpu: null,
          disk: { total: 100 * GB, used: 97 * GB },
          memory: { total: 32 * GB, used: 27 * GB },
          network: null,
        },
      })
    );

    const live = textOf(panelOf(html, "Live"));

    expect(metersOf(html)).toEqual([
      ["Memory, warning", "27 of 32 GiB, 84%"],
      ["Home directory", "97 of 100 GiB, 97%, high"],
    ]);
    expect(live).not.toContain("CPU");
    expect(live).not.toContain("Network");
    expect(live).not.toContain("–");
  });

  test("says in one line why there is nothing to draw, and draws no meter", () => {
    const offline = view(
      machine({
        state: "offline",
        t3: null,
        tailscale: tailscale("2026-12-02T08:00:00Z"),
      })
    );

    expect(said(panelOf(offline, "Live"))).toBe(
      "LiveOffline, so its daemon sends no readings."
    );
    expect(said(panelOf(view(machine()), "Live"))).toBe(
      "LiveThis machine's daemon sends no readings."
    );
    expect(metersOf(offline)).toEqual([]);
    expect(textOf(offline)).not.toContain("Storage");
  });
});

describe("a machine's Apps", () => {
  test("lists only its apps, now that the Summary says what the machine is and how T3 Code answers", () => {
    const html = view(
      machine({ apps: [{ id: "board", running: false, version: "0.2.0" }] })
    );

    const apps = html.slice(html.indexOf(">Apps</h2>"));

    expect(elementsOf(apps.slice(0, apps.indexOf("</ul>")), "li")).toHaveLength(
      1
    );
    expect(textOf(apps)).not.toContain("answered in");
    expect(textOf(view(machine()))).not.toContain(">Apps<");
  });
});
