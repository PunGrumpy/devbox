import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineCard } from "@/components/machine-card";
import { MachineTable } from "@/components/table";
import { attention, worstOf } from "@/lib/attention";
import type { Machine, Run, Snapshot } from "@/lib/machines";
import { COLUMNS, DEFAULT_SORT, tableRows } from "@/lib/table";

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: {
      agents: ["claude"],
      apps: ["herdr"],
      tools: ["node"],
      skills: [],
    },
    devbox: null,
    here: false,
    installed: { agents: ["claude"], tools: ["node"] },
    kind: "computer",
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

const HISTORY = {
  latency: {},
  vitals: {},
  sampleSeconds: 60,
  startedAt: "2026-12-02T00:00:00Z",
  states: {},
};

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const NOW = Date.parse("2026-12-02T10:00:00Z");

const marksOf = (machines: readonly Machine[]) =>
  worstOf(
    attention(
      {
        cloudflare: null,
        enroll: false,
        generatedAt: "2026-12-02T10:00:00Z",
        history: HISTORY,
        key: null,
        latest: { t3: null },
        looping: {},
        machines: [...machines],
        tailscale: true,
      },
      NOW
    )
  );

const tableHtml = (
  machines: readonly Machine[],
  kept: Pick<Snapshot, "outages" | "watched"> = {}
) =>
  renderToStaticMarkup(
    <MachineTable
      marks={marksOf(machines)}
      now={NOW}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={tableRows({ ...kept, machines }, NOW)}
      sort={DEFAULT_SORT}
    />
  );

const table = (machines: readonly Machine[]) => textOf(tableHtml(machines));

const GB = 1024 ** 3;

const fullDisk = {
  cpu: null,
  disk: { total: 200 * GB, used: 194 * GB },
  load: 0.3,
  memory: { total: 16 * GB, used: 4 * GB },
  network: null,
} satisfies Machine["vitals"];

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

const namesOf = (html: string, selector: string) =>
  elementsOf(html, selector).map(({ attributes }) =>
    attributes.get("aria-label")
  );

const card = (m: Machine) =>
  textOf(
    renderToStaticMarkup(
      <MachineCard
        barReadouts={[]}
        bars={[]}
        day=""
        latency={{
          buckets: [],
          percentiles: null,
          readouts: [],
        }}
        machine={m}
        now={Date.parse("2026-12-02T10:00:00Z")}
      />
    )
  );

const cardHtml = (m: Machine) =>
  renderToStaticMarkup(
    <MachineCard
      barReadouts={[]}
      bars={[]}
      cloudflare={{ kind: "token", zone: "example.com" }}
      day=""
      latency={{ buckets: [], percentiles: null, readouts: [] }}
      latest="0.9.4"
      machine={m}
      now={NOW}
    />
  );

const running = {
  endedAt: null,
  id: "20261202T102000000Z-new000",
  startedAt: "2026-12-02T10:20:00.000Z",
  status: "running",
  tail: [],
  what: "apply",
} satisfies Run;

const cellOf = (vitals: Machine["vitals"], key: string) => {
  const cells = tableHtml([machine("edge-7", { vitals })])
    .split("<tbody")[1]
    ?.split("<td");

  return textOf(
    `<td${cells?.[COLUMNS.findIndex((column) => column.key === key)] ?? ""}`
  );
};

const cellsIn = (html: string, key: string) =>
  (html.split("<tbody")[1]?.split("<tr").slice(1) ?? []).map(
    (row) =>
      `<td${row.split("<td")[COLUMNS.findIndex((column) => column.key === key)] ?? ""}`
  );

describe("the machine list's last 30 days", () => {
  const html = tableHtml(
    [machine("edge-7"), machine("edge-8", { state: "offline" })],
    {
      outages: [
        { machine: "edge-8", since: "2026-12-02T05:00:00Z", until: null },
        {
          machine: "edge-7",
          since: "2026-11-20T09:00:00Z",
          until: "2026-11-20T10:00:00Z",
        },
      ],
      watched: {
        "edge-7": "2026-10-01T10:00:00Z",
        "edge-8": "2026-10-01T10:00:00Z",
      },
    }
  );

  test("say how long each machine has been in its state", () => {
    expect(cellsIn(html, "state").map(textOf)).toEqual([
      "Online12d",
      "Offline5h",
    ]);
  });

  test("show a bar a day, a day with an outage in the warning tone, and the share up", () => {
    const [days = ""] = cellsIn(html, "days");

    expect(days.match(/<span class="h-4 w-1 /gu)).toHaveLength(30);
    expect(days.match(/bg-accent/gu)).toHaveLength(1);
    expect(cellsIn(html, "uptime").map(textOf)).toEqual(["99.86%", "99.30%"]);
  });

  test("are unknown from a hub too old to say since when it watched", () => {
    const old = tableHtml([machine("edge-7")]);

    expect(cellsIn(old, "days").map(textOf)).toEqual(["–Unknown"]);
    expect(cellsIn(old, "uptime").map(textOf)).toEqual(["–Unknown"]);
  });
});

describe("the machine list", () => {
  test("a row's link says the machine lacks what it chose, after how much it needs you and why", () => {
    const html = tableHtml([
      machine("edge-7", { installed: { agents: [], tools: [] } }),
      machine("edge-8", {
        apps: [{ id: "herdr", running: false, version: null }],
      }),
      machine("edge-9", {
        apps: [{ id: "herdr", running: false, version: null }],
        installed: { agents: ["claude"], tools: [] },
        vitals: fullDisk,
      }),
    ]);

    expect(namesOf(html, "a[data-row]")).toEqual([
      "edge-7, warning, 3 things it chose are missing",
      "edge-8",
      "edge-9, needs you now, Disk is 97% full, missing one thing it chose",
    ]);
  });

  test("the mark is a link of its own to the machine's Setup, in the Tab order with its row", () => {
    const html = tableHtml([
      machine("edge-7", { installed: { agents: [], tools: [] } }),
      machine("edge-8", { installed: { agents: [], tools: [] } }),
    ]);

    const marks = elementsOf(html, 'a[href$="/workspace"]');

    expect(
      marks.map(({ attributes, text }) => [
        text,
        attributes.get("href"),
        attributes.get("tabindex"),
      ])
    ).toEqual([
      ["3 missing, open Workspace", "#/machines/edge-7/workspace", "0"],
      ["3 missing, open Workspace", "#/machines/edge-8/workspace", "-1"],
    ]);
    expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<a /u);
  });

  test("the card says the same beside the machine's name", () => {
    expect(
      card(machine("edge-7", { installed: { agents: [], tools: [] } }))
    ).toContain("edge-73 missing, open Workspace");
  });

  test("shows nothing for what is left over, for an older spoke, while a run goes, or while the machine still sets itself up", () => {
    const text = table([
      machine("edge-7", {
        apps: [{ id: "herdr", running: false, version: null }],
        installed: { agents: ["claude", "codex"], tools: ["node", "go"] },
      }),
      machine("edge-8", { installed: null }),
      machine("edge-9", {
        installed: { agents: [], tools: [] },
        runs: [running],
      }),
      machine("edge-10", {
        installed: { agents: [], tools: [] },
        runs: [{ ...running, endedAt: "2026-12-02T10:21:00Z", status: "ok" }],
        settingUp: true,
      }),
    ]);

    expect(text).not.toContain("missing");
  });
});

describe("the machine table", () => {
  test("says a machine is setting itself up while it is, or while a run goes", () => {
    const text = table([
      machine("edge-9", { runs: [running] }),
      machine("edge-10", { settingUp: true, state: "online" }),
      machine("edge-11", { chosen: null }),
      machine("edge-12", { runs: [running], state: "offline" }),
    ]);

    expect(text.match(/Setting up…/gu)).toHaveLength(2);
    expect(text).toContain("edge-11Online");
    expect(text).toContain("edge-12Offline");
  });

  test("names how much a machine needs you and why beside its name, and this machine apart from it", () => {
    const html = tableHtml([
      machine("edge-9", { chosen: null, here: true, vitals: fullDisk }),
      machine("edge-21", { chosen: null, spoke: "untrusted" }),
      machine("edge-7", { chosen: null }),
    ]);

    expect(namesOf(html, "a[data-row]")).toEqual([
      "edge-7",
      "edge-9, needs you now, Disk is 97% full, this machine",
      "edge-21, for your information, Does not trust this hub, so changes from here are off",
    ]);
  });

  test("has no Latency column, which stays on the machine's page", () => {
    expect(table([machine("edge-9")])).not.toContain("Latency");
  });

  test("has no T3 Code column, since T3 Code is one of a machine's apps", () => {
    const html = tableHtml([machine("edge-9")]);

    expect(elementsOf(html, "thead th").map(({ text }) => text)).toEqual([
      "Name",
      "State",
      "Last 30 days",
      "Uptime",
      "Apps",
      "System",
      "Load",
      "CPU",
      "Memory",
      "Disk",
      "Network",
    ]);
  });

  test("shows CPU as a percent and network as a rate, and a dash for either a machine does not report", () => {
    const reporting = {
      ...fullDisk,
      cpu: 42.5,
      network: { received: 1_200_000, sent: 57_000 },
    };

    expect(cellOf(reporting, "cpu")).toStartWith("43%");
    expect(cellOf(reporting, "network")).toStartWith("1.3 MB/s");
    expect(cellOf(fullDisk, "cpu")).toContain("Unknown");
    expect(cellOf(fullDisk, "network")).toContain("Unknown");
  });

  test("the card shows CPU and network beside load, memory and disk", () => {
    const text = card(
      machine("edge-7", {
        vitals: {
          ...fullDisk,
          cpu: 42.5,
          network: { received: 1_200_000, sent: 57_000 },
        },
      })
    );

    expect(text).toContain("CPU43%");
    expect(text).toContain("Network1.3 MB/s");
    expect(card(machine("edge-8", { vitals: fullDisk }))).not.toContain("CPU");
  });
});

describe("a machine's card", () => {
  const t3 = {
    environmentId: "env-1",
    label: "T3 Code",
    latencyMs: 40,
    link: null,
    url: "https://edge-7.tail1234.ts.net:3773",
    version: "0.9.2",
  };

  test("keeps the machine's actions in one menu, before Open T3 Code", () => {
    const html = cardHtml(machine("edge-7", { t3 }));
    const items = elementsOf(html, '[role="menuitem"]').map(({ text }) => text);

    const named = elementsOf(html, "button[aria-label], a").map(
      ({ attributes, text }) => attributes.get("aria-label") ?? text
    );

    expect(items).toEqual(["Update", "Pair this device", "Publish"]);
    const menu = named.indexOf("More actions for edge-7");

    expect(menu).toBeGreaterThan(-1);
    expect(named[menu + 1]).toBe("Open T3 Code");
  });

  test("keeps its state where Open T3 Code would be, after the menu, when it has no T3 Code", () => {
    const html = cardHtml(machine("edge-7"));
    const items = elementsOf(html, '[role="menuitem"]').map(({ text }) => text);
    const text = textOf(html);

    expect(items).toEqual(["Publish"]);
    expect(text).not.toContain("Open T3 Code");
    expect(text.indexOf("Publish")).toBeLessThan(text.indexOf("Online"));
  });

  test("shows no menu when there is nothing to do", () => {
    const html = cardHtml(machine("edge-7", { spoke: "untrusted" }));

    expect(html).not.toContain("More actions for edge-7");
    expect(textOf(html)).toContain("Online");
  });
});
