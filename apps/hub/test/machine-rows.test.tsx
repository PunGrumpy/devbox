import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineRows } from "@/components/rows";
import type { Severity } from "@/lib/attention";
import type { Machine } from "@/lib/machines";
import { tableRows } from "@/lib/table";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const GB = 1024 ** 3;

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

const HISTORY = {
  latency: {},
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

const fleet = [
  machine("edge-7", { state: "t3" }),
  machine("edge-9", { state: "t3" }),
  machine("edge-12"),
  machine("edge-15", { state: "offline" }),
];

const rows = (
  machines: readonly Machine[],
  marks: ReadonlyMap<string, Severity> = new Map()
) =>
  renderToStaticMarkup(
    <MachineRows marks={marks} now={NOW} rows={tableRows(machines, HISTORY)} />
  );

describe("the machine list on a phone", () => {
  test("is a list with one link for each machine, which opens it", () => {
    const html = rows(fleet);

    expect(elementsOf(html, "ul > li")).toHaveLength(4);
    expect(
      elementsOf(html, "li a").map(({ attributes }) => attributes.get("href"))
    ).toEqual([
      "#/machines/edge-7",
      "#/machines/edge-9",
      "#/machines/edge-12",
      "#/machines/edge-15",
    ]);
  });

  test("names each link by the machine, how much it needs you, what it lacks and its state", () => {
    const drifting = machine("edge-9", {
      chosen: { agents: ["claude", "grok"], apps: [], tools: [] },
      installed: { agents: ["claude"], tools: [] },
      state: "t3",
      t3: {
        environmentId: "env-1",
        label: "T3 Code",
        latencyMs: 40,
        link: null,
        url: null,
        version: "0.9.2",
      },
      vitals: {
        disk: { total: 200 * GB, used: 196 * GB },
        load: 0.3,
        memory: { total: 16 * GB, used: 4 * GB },
      },
    });

    const html = rows(
      [drifting, machine("edge-7", { here: true })],
      new Map([["edge-9", "urgent"]])
    );

    expect(
      elementsOf(html, "a").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual([
      "edge-9, needs you now, missing one thing it chose, T3 Code ready, T3 Code 0.9.2, disk 98%, high",
      "edge-7, this machine, Online",
    ]);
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
