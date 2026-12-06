import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { RemoveMachine } from "@/components/remove";
import type { Machine } from "@/lib/machines";

const machine = (over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: [],
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const shown = (m: Machine, enroll = false) =>
  renderToStaticMarkup(
    <RemoveMachine enroll={enroll} hubKey="hub-key-1" machine={m} />
  );

describe("Remove from hub on a machine's page", () => {
  test("offers to remove a machine that trusts the hub, behind a confirm", () => {
    const html = shown(machine());

    expect(textOf(html)).toContain("Remove from hub");
    expect(html).toContain('aria-expanded="false"');
    expect(textOf(html)).not.toContain("devbox leave");
  });

  test("asks a public machine to be unpublished first, with nothing to press", () => {
    const html = shown(
      machine({ tunnel: { url: "https://t3-edge-7.example.com" } }),
      true
    );

    expect(textOf(html)).toContain("Unpublish it first");
    expect(html).not.toContain("<button");
  });

  test("on a hub on Cloudflare, offers to forget a machine that does not take its requests, with what to run on it", () => {
    const text = textOf(shown(machine({ spoke: "untrusted" }), true));

    expect(text).toContain("Forget on the hub only");
    expect(text).toContain("devbox leave --trust=hub-key-1");
  });

  test("on a hub on a machine, says what to run on one with no spoke, and shows nothing for one that does not trust it", () => {
    const text = textOf(shown(machine({ spoke: null })));

    expect(text).toContain("devbox leave --trust=hub-key-1");
    expect(text).not.toContain("Forget");
    expect(shown(machine({ spoke: "untrusted" }))).toBe("");
  });
});
