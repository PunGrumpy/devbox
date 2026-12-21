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
import { latencyBands, latencyPercentiles } from "@/lib/latency";
import { isSampled, latencyNote } from "@/lib/machines";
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

const failing = (unit: string) => ({
  unit,
  active: "failed",
  description: "",
  restarts: 0,
  since: null,
  sub: "failed",
});

const HOST: Host = {
  disks: [],
  ops: [],
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
};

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
      cloudflare={shot.cloudflare}
      hubKey="hub-key-1"
      items={attention(shot, NOW)}
      latency={{
        bands: latencyBands([samples], 60),
        note: latencyNote(shot.history, [m.name]),
        percentiles: latencyPercentiles(samples),
        readouts: [],
      }}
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
      sampled={isSampled(shot.history.states[m.name] ?? "")}
      tab={tab}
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

const factsOf = (html: string) => {
  const terms = elementsOf(html, "dt").map(({ text }) => text);

  return new Map(
    elementsOf(html, "dd").map(({ text }, index) => [terms[index] ?? "", text])
  );
};

const readingsOf = (html: string) =>
  new Map(
    elementsOf(html, "[data-reading]").map(({ text }) => {
      const [label = "", now = ""] = text.split(" ");

      return [label, text.slice(label.length + 1) || now];
    })
  );

const sectionOf = (whole: string, title: string) => {
  const html = whole.slice(0, whole.lastIndexOf('-services-panel"'));
  const heading = html.indexOf(`>${title}</h2>`);

  if (heading === -1) {
    return null;
  }

  const from = html.lastIndexOf("<section", heading);

  return html.slice(from, html.indexOf("</section>", from));
};

const said = (html: string | null) =>
  textOf(html ?? "").replaceAll("&#x27;", "'");

const attentionOf = (html: string) => {
  const heading = html.indexOf(">Needs a look<span");

  if (heading === -1) {
    return null;
  }

  const from = html.lastIndexOf("<section", heading);

  return html.slice(from, html.indexOf("</section>", from));
};

const attributesOf = (html: string, selector: string) =>
  elementsOf(html, selector).map(({ attributes }) => attributes);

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
        items={[]}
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

  test("says what the machine is under its name, and leaves where it answers to its facts, which offer each address to copy", () => {
    const html = view(
      machine({
        host: {
          ...HOST,
          hardware: { product: "Droplet", vendor: "DigitalOcean" },
          os: { id: "ubuntu", name: "Ubuntu", version: "24.04" },
        },
        tunnel: { url: "https://t3-edge-7.example.com" },
      }),
      "overview",
      CLOUDFLARE
    );

    const facts = factsOf(html);

    expect(textOf(headerOf(html))).toBe(
      "edge-7OnlineUbuntu 24.04 · VM · DigitalOcean"
    );
    expect(facts.has("System")).toBe(false);
    expect(facts.has("Provider")).toBe(false);
    expect(facts.get("Address")).toBe("tailscale-ip-21");
    expect(facts.get("Tailnet name")).toBe("edge-7.tail1234.ts.net");
    expect(facts.get("Public at")).toBe("https://t3-edge-7.example.com");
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
  test("does not offer a Linux root install on native Windows, but does on WSL", () => {
    const client = { ...tailscale(), os: "windows" };

    const services = (kind: "windows" | "wsl") =>
      textOf(view(machine({ kind, tailscale: client }), "services"));

    expect(services("windows")).toContain("Linux with systemd");
    expect(services("windows")).not.toContain("Install devboxd as root");
    expect(services("wsl")).toContain("Install devboxd as root");
  });

  test("are a tab list with the chosen tab alone in the Tab order", () => {
    for (const tab of MACHINE_TABS) {
      const tabs = attributesOf(view(machine(), tab), "[data-tab]");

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
    const tabs = attributesOf(html, "[data-tab]");
    const panels = attributesOf(html, "section[role=tabpanel]");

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

  test("say what needs a look in them, but not while Overview says it itself", () => {
    const m = machine({
      host: {
        ...HOST,
        services: [failing("nginx.service")],
        updates: {
          checkedAt: "2026-12-02T09:00:00Z",
          pending: 2,
          rebootRequired: true,
          security: 0,
        },
      },
      installed: { agents: [], tools: [] },
      runs: [run({ status: "failed" })],
    });

    const namesOn = (tab: MachineTab) =>
      elementsOf(view(m, tab), "[data-tab]").map(({ text }) => text);

    expect(namesOn("logs")).toEqual([
      "Overview",
      "Services, a service failed",
      "Processes",
      "Network",
      "Updates, a reboot is required",
      "Logs",
      "Workspace, 2 missing",
      "Activity, the last run failed",
    ]);
    expect(namesOn("overview")).toEqual([
      "Overview",
      "Services",
      "Processes",
      "Network",
      "Updates",
      "Logs",
      "Workspace",
      "Activity",
    ]);
  });

  test("say that security updates wait, on Overview too, which does not say it itself", () => {
    const m = machine({
      host: {
        ...HOST,
        updates: {
          checkedAt: "2026-12-02T09:00:00Z",
          pending: 5,
          rebootRequired: true,
          security: 3,
        },
      },
    });

    const updatesOn = (tab: MachineTab) =>
      elementsOf(view(m, tab), "[data-tab=updates]").map(({ text }) => text);

    expect(updatesOn("overview")).toEqual(["Updates, 3 security updates"]);
    expect(updatesOn("logs")).toEqual([
      "Updates, a reboot is required, 3 security updates",
    ]);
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
      const tabs = elementsOf(top(m, false, after(m, events)), "[data-tab]");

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
        "The hub has heard from no daemon on edge-7, so it has none of its runs.",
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

const GB = 1024 ** 3;

const READINGS = {
  cpu: 42.5,
  disk: { total: 466 * GB, used: 196 * GB },
  load: 0.3,
  memory: { total: 32 * GB, used: 17 * GB },
  network: { received: 12_400_000, sent: 3_100_000 },
};

describe("a machine's Overview", () => {
  test("starts with what needs you on this machine, then its readings, how it stayed up, its apps and what it is", () => {
    const html = page(
      snapshot(
        machine({
          apps: [{ id: "board", running: true, version: "0.2.0" }],
          installed: { agents: ["claude"], tools: [] },
          runs: [run({ status: "failed", tail: ["error: no space left"] })],
          vitals: READINGS,
        }),
        { outages: [], watched: WATCHED }
      )
    );

    const order = [
      ">Needs a look<span",
      ">Usage</h2>",
      ">Uptime</h2>",
      ">Apps</h2>",
      ">Machine</h2>",
    ].map((part) => html.indexOf(part));

    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  test("lists Rex with its sessions and no link to its address, which serves no page", () => {
    const html = view(
      machine({
        apps: [{ id: "rex", running: true, version: "0.1.0" }],
        rex: {
          dnsName: "edge-7-rex.tail1234.ts.net",
          sessions: [{ id: "s1", label: "api", programs: [] }],
          startedAt: "2026-12-02T09:00:00Z",
          version: "0.1.0",
        },
      })
    );

    expect(said(sectionOf(html, "Apps"))).toBe(
      "AppsT3 Code 0.9.4Running, 40 msRex 0.1.0Running, 1 session"
    );
    expect(
      elementsOf(html, "a").map(({ attributes }) => attributes.get("href"))
    ).not.toContain("https://edge-7-rex.tail1234.ts.net");
  });

  test("has no Apps for a machine that reports none", () => {
    expect(
      sectionOf(view(machine({ chosen: null, t3: null })), "Apps")
    ).toBeNull();
  });

  test("says in one line that nothing needs a look when nothing does", () => {
    const html = view(machine());

    expect(attentionOf(html)).toBeNull();
    expect(said(html.slice(0, html.indexOf(">Usage</h2>")))).toContain(
      "Nothing needs a look."
    );
  });

  test("leaves an offline machine with nothing else to say to its header", () => {
    const offline = view(
      machine({
        state: "offline",
        tailscale: tailscale("2026-12-02T08:00:00Z"),
      })
    );

    expect(attentionOf(offline)).toBeNull();
    expect(offline).not.toContain("Nothing needs a look.");
    expect(textOf(headerOf(offline))).toBe("edge-7Offline2h agoLinux · VM");
  });

  test("titles what needs a look and counts it, a row each", () => {
    const html = view(
      machine({
        host: {
          ...HOST,
          services: [failing("nginx.service")],
          updates: {
            checkedAt: "2026-12-02T09:00:00Z",
            pending: 2,
            rebootRequired: true,
            security: 0,
          },
        },
      })
    );

    const section = attentionOf(html) ?? "";

    expect(elementsOf(section, "h2").map(({ text }) => text)).toEqual([
      "Needs a look2",
    ]);
    expect(elementsOf(section, "li")).toHaveLength(2);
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
      elementsOf(attentionOf(html) ?? "", `a[href="${href}"]`).map(
        ({ text }) => text
      );

    expect(linked("#/machines/edge-7/activity")).toEqual(["View log"]);
    expect(linked("#/machines/edge-7/workspace")).toEqual([
      "View workspace",
      "Show how",
    ]);
  });

  test("holds what its devboxd raises in the same list, most urgent first, each leading to its tab", () => {
    const html = view(
      machine({
        host: {
          ...HOST,
          services: [failing("nginx.service"), failing("backup.service")],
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

    const list = attentionOf(html) ?? "";
    const lines = elementsOf(list, "li").map(({ text }) => text);

    expect(lines).toHaveLength(3);
    expect(lines[0]).toStartWith(
      "Needs you now: 2 services failed.backup.service, nginx.service"
    );
    expect(lines[1]).toContain("Waits for a reboot to finish its updates.");
    expect(lines[2]).toContain("Does not trust this hub");
    expect(elementsOf(list, "a").map(({ text }) => text)).toEqual([
      "View services",
      "View updates",
      "Show how",
    ]);
  });

  test("says which unit keeps restarting when the hub says one does", () => {
    const html = page(
      snapshot(machine(), { looping: { "edge-7": ["t3code.service"] } })
    );

    expect(textOf(attentionOf(html) ?? "")).toContain(
      "t3code.service keeps restarting."
    );
  });

  test("says that what it shows of an offline machine is old", () => {
    const html = view(
      machine({
        host: { ...HOST, receivedAt: "2026-12-02T05:00:00Z" },
        state: "offline",
        tailscale: tailscale("2026-12-02T05:00:00Z"),
      })
    );

    expect(html.slice(0, html.indexOf(">Usage</h2>"))).toContain("5h ago");
  });
});

const usageOf = (m: Machine, states = "") =>
  said(sectionOf(view(m, "overview", null, states), "Usage"));

const withDisk = (state: Machine["state"]) =>
  machine({
    state,
    host: {
      ...HOST,
      disks: [
        {
          device: "/dev/vda1",
          fs: "ext4",
          mount: "/",
          total: 100 * GB,
          used: 40 * GB,
        },
      ],
    },
    t3: null,
  });

describe("a machine's readings", () => {
  test("say what each is now, in one row, and the first that has a chart to draw is open", () => {
    const html = view(machine({ latencyMs: 12.4, vitals: READINGS }));

    expect([...readingsOf(html)]).toEqual([
      ["CPU", "43%"],
      ["Memory", "53%"],
      ["Disk", "42%"],
      ["Load", "30%"],
      ["Network", "16 MB/s"],
      ["Latency", "12 ms"],
    ]);
    expect(
      attributesOf(html, '[data-reading][aria-selected="true"]').map((attrs) =>
        attrs.get("data-reading")
      )
    ).toEqual(["cpu"]);
  });

  test("say a worrying level in words, and leave out what an older daemon does not report", () => {
    const html = view(
      machine({
        t3: null,
        vitals: {
          ...READINGS,
          cpu: null,
          disk: { total: 100 * GB, used: 97 * GB },
          memory: { total: 32 * GB, used: 27 * GB },
          network: null,
        },
      })
    );

    expect([...readingsOf(html)]).toEqual([
      ["Memory", "84%, warning"],
      ["Disk", "97%, high"],
      ["Load", "30%"],
      ["Latency", "–Unknown"],
    ]);
  });

  test("read the disk from devboxd where no spoke reports, and keep its disks once it is offline", () => {
    for (const [state, now] of [
      ["online", "40%"],
      ["offline", "–Unknown"],
    ] as const) {
      const html = view(withDisk(state));

      expect([...readingsOf(html)]).toEqual([
        ["Disk", now],
        ["Latency", "–Unknown"],
      ]);
      expect(said(sectionOf(html, "Usage"))).toContain(
        "Disks/40 of 100 GiB40%"
      );
    }
  });

  test("give T3 Code's answer time as the latency where the hub is too old to time the machine", () => {
    expect(readingsOf(view(machine())).get("Latency")).toBe("40 ms");
  });

  test("give no latency for an offline machine, though its hub once timed it", () => {
    const html = view(machine({ latencyMs: 30, state: "offline", t3: null }));

    expect(readingsOf(html).has("Latency")).toBe(false);
  });

  test("with none, say in one line why", () => {
    const silent = machine({ t3: null });

    expect(usageOf(machine({ state: "offline", t3: null }))).toBe(
      "UsageOffline, so its daemon sends no readings."
    );
    expect(usageOf(silent)).toBe(
      "UsageThis machine's daemon sends no readings. No history yet. The hub's next check starts this chart."
    );
    expect(usageOf(silent, "1".repeat(30))).toContain(
      "Its devbox is too old to time the hub, or it is reached only through a T3 Code link."
    );
  });
});

const WATCHED = { "edge-7": "2026-10-20T10:00:00Z" };

const ENDED = {
  machine: "edge-7",
  since: "2026-12-01T06:00:00Z",
  until: "2026-12-01T07:00:00Z",
};

const uptimeOf = (outages?: readonly Outage[], watched?: Snapshot["watched"]) =>
  sectionOf(view(machine(), "overview", null, "", outages, watched), "Uptime");

describe("a machine's Uptime", () => {
  test("says its share up and its outages over 30 days beside its title", () => {
    expect(said(uptimeOf([ENDED], WATCHED))).toStartWith(
      "Uptime99.86%, 1 outage30 days agoToday"
    );
    expect(said(uptimeOf([], WATCHED))).toBe(
      "Uptime100%, no outages30 days agoToday"
    );
  });

  test("still lists the outages of a hub too old to say since when it watched, and is left out without any", () => {
    expect(said(uptimeOf([ENDED]))).toMatch(/^UptimeOffline .*1h$/u);
    expect(uptimeOf([])).toBeNull();
    expect(uptimeOf()).toBeNull();
  });

  test("lists only this machine's outages, without its name", () => {
    const uptime = said(
      uptimeOf([
        { machine: "EDGE-7", since: "2026-12-02T07:00:00Z", until: null },
        {
          machine: "edge-8",
          since: "2026-12-02T06:00:00Z",
          until: "2026-12-02T06:30:00Z",
        },
        ENDED,
      ])
    );

    expect(uptime).toContain("3h so far");
    expect(uptime).toContain("1h");
    expect(uptime).not.toContain("30m");
    expect(uptime.toLowerCase()).not.toContain("edge-");
  });
});

describe("a machine's facts", () => {
  test("say where the machine answers, what its daemon runs and how it stands with this hub, and leave what it is and how big to the header", () => {
    const html = view(
      machine({
        devbox: { commit: "ac202d2f00d", version: "0.1.0" },
        vitals: {
          ...VITALS_SINCE("2026-11-20T10:00:00Z"),
          cores: 8,
          memory: { total: 30 * GB, used: 9 * GB },
        },
      })
    );

    expect(textOf(headerOf(html))).toEndWith("Linux · VM · 8 cores · 30 GiB");
    expect([...factsOf(html)]).toEqual([
      ["Address", "tailscale-ip-21"],
      ["Tailnet name", "edge-7.tail1234.ts.net"],
      ["devbox", "0.1.0 ac202d2"],
      ["devboxd", "Not installed"],
      ["This hub", "Trusted"],
      ["Agent link", "Not linked"],
    ]);
  });

  test("leave to Needs a look that its devbox does not trust this hub", () => {
    const untrusted = view(machine({ spoke: "untrusted" }));

    expect(textOf(attentionOf(untrusted) ?? "")).toContain(
      "Does not trust this hub"
    );
    expect(factsOf(untrusted).has("This hub")).toBe(false);
  });
});

const unitsOf = (units: Machine["units"], over: Partial<Machine> = {}) =>
  sectionOf(view(machine({ units, ...over })), "Units not running");

describe("a machine's units", () => {
  test("show only where one does not run, with what systemd says and its restarts", () => {
    const html = unitsOf([
      { active: "active", restarts: 0, unit: "t3code.service" },
      { active: "failed", restarts: 3, unit: "rex.service" },
      { active: "activating", restarts: 0, unit: "devbox-board.service" },
    ]);

    expect(elementsOf(html ?? "", "li").map(({ text }) => text)).toEqual([
      "rex.servicefailed, 3 restarts",
      "devbox-board.serviceactivating",
    ]);
  });

  test("are left out when all run, when there are none, and when the daemon does not say", () => {
    expect(
      unitsOf([{ active: "active", restarts: 2, unit: "t3code.service" }])
    ).toBeNull();
    expect(unitsOf([])).toBeNull();
    expect(unitsOf(null)).toBeNull();
  });

  test("leave a failed one to Needs a look once that names it", () => {
    expect(
      unitsOf([{ active: "failed", restarts: 0, unit: "rex.service" }], {
        host: { ...HOST, services: [failing("rex.service")] },
      })
    ).toBeNull();
  });
});
