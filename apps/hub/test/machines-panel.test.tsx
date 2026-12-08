import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachinesLayout } from "@/components/machines";
import { attention, worstOf } from "@/lib/attention";
import type { Machine, Snapshot } from "@/lib/machines";
import { tableRows } from "@/lib/table";
import type { Sort } from "@/lib/table";
import type { View } from "@/lib/view";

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
    latest: { t3: null },
    looping: {},
    machines: [...machines],
    tailscale: true,
  }) satisfies Snapshot;

const fullDisk = {
  cpu: null,
  disk: { total: 200 * GB, used: 196 * GB },
  memory: { total: 16 * GB, used: 4 * GB },
  load: 0.3,
  network: null,
} satisfies Machine["vitals"];

const fleet = [
  machine("edge-1"),
  machine("edge-10", { spoke: "untrusted" }),
  machine("edge-2", { state: "offline" }),
  machine("edge-9", { vitals: fullDisk }),
  machine("edge-11"),
  machine("edge-3", { vitals: fullDisk }),
];

const BY_NAME_DOWN = { direction: "descending", key: "name" } satisfies Sort;

const layout = (view: View, wide: boolean, sort: Sort = BY_NAME_DOWN) => {
  const shot = snapshot(fleet);

  return renderToStaticMarkup(
    <MachinesLayout
      cloudflare={null}
      days={
        new Map(
          fleet.map(({ name }) => [
            name,
            {
              barReadouts: [],
              bars: [],
              day: "",
              latency: { buckets: [], percentiles: null, readouts: [] },
            },
          ])
        )
      }
      empty={null}
      hubKey={null}
      latest={null}
      marks={worstOf(attention(shot, NOW))}
      now={NOW}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={tableRows({ machines: fleet }, NOW)}
      sort={sort}
      view={view}
      wide={wide}
    />
  );
};

const count = (html: string, selector: string) => {
  let found = 0;

  new HTMLRewriter()
    .on(selector, {
      element: () => {
        found += 1;
      },
    })
    .transform(html);

  return found;
};

const machineLinks = (html: string, selector: string) => {
  const names: string[] = [];

  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        names.push(element.getAttribute("href") ?? "");
      },
    })
    .transform(html);

  return names.map((href) => href.replace("#/machines/", ""));
};

describe("the machine list by screen", () => {
  test("on a narrow screen is rows of two lines, whatever view was chosen", () => {
    for (const view of ["table", "cards"] as const) {
      const html = layout(view, false);

      expect(count(html, "table")).toBe(0);
      expect(count(html, "ul > li > a > span.col-start-2")).toBe(fleet.length);
      expect(count(html, "fieldset")).toBe(0);
    }
  });

  test("on a wide screen is the table or the cards, as the view chosen says", () => {
    const table = layout("table", true);
    const cards = layout("cards", true);

    expect(count(table, "table")).toBe(1);
    expect(count(table, "a[data-row]")).toBe(fleet.length);
    expect(count(table, "span.col-start-2")).toBe(0);
    expect(count(cards, "table")).toBe(0);
    expect(count(cards, "span.col-start-2")).toBe(0);
    expect(count(cards, "ul > li")).toBe(fleet.length);
  });

  test("on a narrow screen puts the machines that need you first, then by name, whatever the sort", () => {
    expect(machineLinks(layout("table", false), "li > a")).toEqual([
      "edge-3",
      "edge-9",
      "edge-2",
      "edge-10",
      "edge-1",
      "edge-11",
    ]);
  });

  test("on a wide screen keeps the sort chosen", () => {
    expect(machineLinks(layout("table", true), "a[data-row]")).toEqual([
      "edge-11",
      "edge-10",
      "edge-9",
      "edge-3",
      "edge-2",
      "edge-1",
    ]);
  });
});
