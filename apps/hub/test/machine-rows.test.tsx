import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MachineTable } from "@/components/table";
import { attention, worstOf } from "@/lib/attention";
import { loadIcons } from "@/lib/icon-store";
import type { Machine } from "@/lib/machines";
import { DEFAULT_SORT, tableRows } from "@/lib/table";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const NOW = Date.parse("2026-12-02T10:00:00Z");
const GB = 1024 ** 3;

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

const HISTORY = {
  latency: {},
  vitals: {},
  sampleSeconds: 60,
  startedAt: "2026-12-01T10:00:00Z",
  states: {},
};

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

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

const t3 = (version: string) => ({
  environmentId: "env-1",
  label: "T3 Code",
  latencyMs: 40,
  link: null,
  url: null,
  version,
});

const vitals = (load: number, diskGb: number) => ({
  load,
  cpu: null,
  disk: { total: 200 * GB, used: diskGb * GB },
  memory: { total: 16 * GB, used: 4 * GB },
  network: null,
});

const marksOf = (machines: readonly Machine[], now = NOW) =>
  worstOf(
    attention(
      {
        cloudflare: null,
        enroll: false,
        generatedAt: "2026-12-02T10:00:00Z",
        history: HISTORY,
        key: null,
        latest: { t3: "0.9.4" },
        looping: {},
        machines: [...machines],
        tailscale: true,
      },
      now
    )
  );

const fleet = [
  machine("edge-7", { state: "online" }),
  machine("edge-9", { state: "online" }),
  machine("edge-12"),
  machine("edge-15", { state: "offline" }),
];

const rows = (machines: readonly Machine[]) =>
  renderToStaticMarkup(
    <MachineTable
      marks={marksOf(machines)}
      now={NOW}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={tableRows({ machines }, NOW)}
      sort={DEFAULT_SORT}
    />
  );

const labelsOf = (html: string) =>
  elementsOf(html, "a[data-row]").map(({ attributes }) =>
    attributes.get("aria-label")
  );

beforeAll(async () => {
  await loadIcons();
});

describe("a machine's row in the table", () => {
  test("is one link for each machine, which opens it", () => {
    const html = rows(fleet);

    expect(elementsOf(html, "tbody tr")).toHaveLength(4);
    expect(
      elementsOf(html, "a[data-row]").map(({ attributes }) =>
        attributes.get("href")
      )
    ).toEqual([
      "#/machines/edge-7",
      "#/machines/edge-9",
      "#/machines/edge-12",
      "#/machines/edge-15",
    ]);
  });

  test("shows an icon even when the machine's platform is unknown", () => {
    const html = rows([
      machine("edge-7", {
        tailscale: {
          dns: "edge-7.tail1234.ts.net",
          ip: "tailscale-ip-21",
          lastSeen: null,
          online: true,
          os: "linux",
        },
      }),
      machine("edge-9"),
    ]);

    const platform = elementsOf(html, "tbody td:nth-child(3)");

    expect(platform.map(({ text }) => text)).toEqual(["Linux", "–Unknown"]);

    for (const row of [1, 2]) {
      expect(
        elementsOf(html, `tbody tr:nth-child(${row}) td:nth-child(3) svg`)
      ).toHaveLength(1);
    }
  });

  test("names each link by the machine, how much it needs you and why, what it lacks and whether it is this machine", () => {
    const drifting = machine("edge-9", {
      chosen: { agents: ["claude", "grok"], apps: [], tools: [], skills: [] },
      installed: { agents: ["claude"], tools: [] },
      state: "online",
      t3: t3("0.9.4"),
      vitals: vitals(0.3, 196),
    });

    expect(
      labelsOf(rows([drifting, machine("edge-7", { here: true })]))
    ).toEqual([
      "edge-7, this machine",
      "edge-9, needs you now, Disk is 98% full, missing one thing it chose",
    ]);
  });

  test("a marked row wears its mark and says why in its name, first, whatever needs you", () => {
    const failed = {
      endedAt: "2026-12-02T09:50:00Z",
      id: "20261202T094800000Z-aaa",
      startedAt: "2026-12-02T09:48:00Z",
      status: "failed",
      tail: ["error: no space left on device"],
      what: "update",
    };

    const machines = [
      machine("edge-1", { runs: [failed], state: "online", t3: t3("0.9.2") }),
      machine("edge-2", {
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
      machine("edge-3", { vitals: vitals(0.3, 194) }),
      machine("edge-4", { vitals: vitals(1.5, 20) }),
      machine("edge-5", {
        chosen: {
          agents: ["claude"],
          apps: ["t3"],
          tools: ["node"],
          skills: [],
        },
        installed: { agents: ["claude"], tools: [] },
      }),
      machine("edge-6", {
        state: "offline",
        tailscale: {
          dns: "edge-6.tail1234.ts.net",
          ip: "tailscale-ip-21",
          lastSeen: "2026-12-02T08:00:00Z",
          online: false,
          os: "linux",
        },
      }),
      machine("edge-7", { state: "online", t3: t3("0.9.2") }),
      machine("edge-8", { spoke: "untrusted" }),
    ];

    const reasons = [
      "Could not update devbox",
      "Codex in api is waiting for you",
      "Disk is 97% full",
      "Load is 150%, more than its cores keep up with",
      "One thing it chose is missing",
      "Offline for 2h",
      "T3 Code 0.9.4 is out",
      "Does not trust this hub, so changes from here are off",
    ];

    const html = rows(machines);
    const marks = marksOf(machines);

    expect(machines.map(({ name }) => marks.get(name)?.kind)).toEqual([
      "run",
      "agent",
      "usage",
      "load",
      "missing",
      "offline",
      "update",
      "untrusted",
    ]);
    expect(
      labelsOf(html).map((label) =>
        reasons.find((reason) => label?.includes(reason) === true)
      )
    ).toEqual(reasons);
    expect(elementsOf(html, "tbody th .bg-destructive")).toHaveLength(4);
    expect(elementsOf(html, "tbody th .bg-severity-warning")).toHaveLength(2);
    expect(labelsOf(html)).toEqual([
      "edge-1, needs you now, Could not update devbox",
      "edge-2, needs you now, Codex in api is waiting for you",
      "edge-3, needs you now, Disk is 97% full",
      "edge-4, needs you now, Load is 150%, more than its cores keep up with",
      "edge-5, warning, One thing it chose is missing",
      "edge-6, warning, Offline for 2h",
      "edge-7, for your information, T3 Code 0.9.4 is out",
      "edge-8, for your information, Does not trust this hub, so changes from here are off",
    ]);
  });

  test("an offline row says once that it is offline", () => {
    const html = rows([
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
    ]);

    expect(labelsOf(html)).toEqual(["edge-15, warning, Offline for 2h"]);
  });

  test("says in words a machine that is setting itself up and one that is offline", () => {
    const text = textOf(
      rows([
        machine("edge-12", { settingUp: true }),
        machine("edge-15", { state: "offline" }),
      ])
    );

    expect(text).toContain("Setting up…");
    expect(text).toContain("Offline");
  });
});

const HOUR = 3_600_000;

describe("the table as the clock ticks", () => {
  test("draws again only the row that now says something else", async () => {
    const machines = [
      machine("edge-7"),
      machine("edge-15", {
        lastHeard: "2026-12-02T08:00:00Z",
        state: "offline",
      }),
    ];

    const drawn: string[] = [];

    const watched = tableRows({ machines }, NOW).map((row) => ({
      ...row,
      get month() {
        drawn.push(row.machine.name);

        return row.month;
      },
    }));

    const host = document.createElement("div");
    const root = createRoot(host);

    const show = async (now: number) => {
      drawn.length = 0;
      await act(async () => {
        root.render(
          <MachineTable
            marks={marksOf(machines, now)}
            now={now}
            onSort={() => {
              throw new Error("nothing sorts in this test");
            }}
            rows={watched}
            sort={DEFAULT_SORT}
          />
        );
        await Promise.resolve();
      });

      const row = host.querySelector("tbody tr:last-child");

      return {
        drawn: [...drawn],
        label: row?.querySelector("a")?.getAttribute("aria-label"),
        state: row?.querySelector("td")?.textContent,
      };
    };

    const first = await show(NOW);
    const second = await show(NOW + 1000);
    const hour = await show(NOW + HOUR);

    await act(async () => {
      root.unmount();
      await Promise.resolve();
    });

    expect(first).toEqual({
      drawn: ["edge-7", "edge-15"],
      label: "edge-15, warning, Offline for 2h",
      state: "Offline2h ago",
    });
    expect(second).toEqual({ ...first, drawn: [] });
    expect(hour).toEqual({
      drawn: ["edge-15"],
      label: "edge-15, warning, Offline for 3h",
      state: "Offline3h ago",
    });
  });
});
