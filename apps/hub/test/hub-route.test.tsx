import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import type { Machine, Snapshot } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

const machine = (name: string) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    name,
  }) satisfies Machine;

const SNAPSHOT = {
  cloudflare: null,
  enroll: false,
  generatedAt: "2026-12-02T10:00:00Z",
  history: {
    latency: {},
    vitals: {},
    sampleSeconds: 60,
    startedAt: "2026-12-02T10:00:00Z",
    states: {},
  },
  key: null,
  latest: { t3: null },
  looping: {},
  machines: [machine("edge-7")],
  tailscale: true,
} satisfies Snapshot;

const at = (address: string) =>
  renderToStaticMarkup(
    <HubPage
      route={parseRoute(address)}
      snapshot={SNAPSHOT}
      status="signed-in"
    />
  );

const headings = (html: string) => {
  const found: string[] = [];

  new HTMLRewriter()
    .on("h1", {
      element: () => {
        found.push("");
      },
      text: ({ text }) => {
        found[found.length - 1] += text;
      },
    })
    .transform(html);

  return found;
};

describe("a machine's address", () => {
  test("that names no machine the hub knows says so", () => {
    const html = at("#/machines/ghost");

    expect(headings(html)).toContain("No such machine");
    expect(html).toContain("The hub knows no machine named ghost.");
  });

  test("that names a machine the hub knows shows that machine", () => {
    const html = at("#/machines/edge-7");

    expect(headings(html)).not.toContain("No such machine");
    expect(headings(html)).toContain("edge-7");
  });

  test("finds its machine whatever case the name is written in, as the hub does", () => {
    const html = at("#/machines/Edge-7");

    expect(headings(html)).not.toContain("No such machine");
    expect(headings(html)).toContain("edge-7");
  });
});
