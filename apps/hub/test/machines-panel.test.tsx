import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachinesPanel } from "@/components/machines";
import { attention, worstOf } from "@/lib/attention";
import type { Machine, Snapshot } from "@/lib/machines";
import { tableRows } from "@/lib/table";
import type { Sort } from "@/lib/table";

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

const layout = (sort: Sort = BY_NAME_DOWN) => {
  const shot = snapshot(fleet);

  return renderToStaticMarkup(
    <MachinesPanel
      empty={null}
      marks={worstOf(attention(shot, NOW))}
      now={NOW}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={tableRows({ machines: fleet }, NOW)}
      sort={sort}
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

describe("the machine list", () => {
  test("is one table with a link for each machine, and no other view to choose", () => {
    const html = layout();

    expect(count(html, "table")).toBe(1);
    expect(count(html, "a[data-row]")).toBe(fleet.length);
    expect(count(html, "ul > li")).toBe(0);
    expect(count(html, '[role="radiogroup"], fieldset')).toBe(0);
  });

  test("keeps the sort chosen, whatever needs you", () => {
    expect(machineLinks(layout(), "a[data-row]")).toEqual([
      "edge-11",
      "edge-10",
      "edge-9",
      "edge-3",
      "edge-2",
      "edge-1",
    ]);
  });

  test("pins each machine's name, so a phone scrolls the rest of the row past it", () => {
    const html = layout();

    expect(count(html, "tbody th.sticky.left-0")).toBe(fleet.length);
    expect(count(html, "thead th.sticky.left-0")).toBe(1);
  });
});
