import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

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

  test("show a bar a day, a day with an outage in the warning tone, and the share up after them", () => {
    const [days = ""] = cellsIn(html, "days");

    const barsIn = (tone: string) => {
      const [, bars = ""] =
        new RegExp(`class="${tone}" d="(?<bars>[^"]*)"`, "u").exec(days) ?? [];

      return [...bars.matchAll(/M(?<left>\d+) 0h4V16h-4z/gu)].map(
        ({ groups }) => Number(groups?.left) / 5
      );
    };

    const down = barsIn("fill-severity-warning");

    expect(down).toEqual([17]);
    expect(
      [...barsIn("fill-muted/35"), ...down].toSorted((a, b) => a - b)
    ).toEqual(Array.from({ length: 30 }, (_, day) => day));
    expect(cellsIn(html, "days").map(textOf)).toEqual(["99.86%", "99.30%"]);
  });

  test("say Unknown in place of the share for a machine the hub has no history of", () => {
    const unwatched = tableHtml([machine("edge-7"), machine("node-8")], {
      watched: { "edge-7": "2026-10-01T10:00:00Z" },
    });

    expect(cellsIn(unwatched, "days").map(textOf)).toEqual(["100%", "Unknown"]);
  });

  test("are unknown from a hub too old to say since when it watched", () => {
    const old = tableHtml([machine("edge-7")]);

    expect(cellsIn(old, "days").map(textOf)).toEqual(["–Unknown"]);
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

  test("has ServerOS's columns, with no T3 Code column, since T3 Code is one of a machine's apps", () => {
    const html = tableHtml([machine("edge-9")]);

    expect(
      elementsOf(html, "thead th").map(({ attributes, text }) => [
        text,
        attributes.get("scope"),
      ])
    ).toEqual(
      [
        "Machine",
        "State",
        "Platform",
        "Last 30 days",
        "CPU",
        "Memory",
        "Disk",
        "Apps",
      ].map((name) => [name, "col"])
    );
    expect(elementsOf(html, 'thead th[aria-sort="ascending"]')).toHaveLength(1);
  });

  test("shows CPU as a percent, memory and disk as used over total, and a dash for what a machine does not report", () => {
    const reporting = { ...fullDisk, cpu: 42.5 };

    expect(cellOf(reporting, "cpu")).toBe("43%");
    expect(cellOf(reporting, "memory")).toBe("4.0 / 16 GiB");
    expect(cellOf(reporting, "disk")).toBe("194 / 200 GiB, high");
    expect(cellOf(fullDisk, "cpu")).toContain("Unknown");
    expect(cellOf(null, "memory")).toContain("Unknown");
  });

  test("names under each machine where it answers on the tailnet, in mono", () => {
    const html = tableHtml([
      machine("edge-7", {
        tailscale: {
          dns: "edge-7.tail1234.ts.net",
          ip: "tailscale-ip-21",
          lastSeen: null,
          online: true,
          os: "linux",
        },
      }),
      machine("edge-8"),
    ]);

    expect(
      elementsOf(html, "tbody th .font-mono").map(({ text }) => text)
    ).toEqual(["edge-7.tail1234.ts.net"]);
  });
});
