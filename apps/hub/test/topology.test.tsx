import { describe, expect, test } from "bun:test";

import { livePage, machine } from "./support/live-page";
import { step } from "./support/step";

const { show } = livePage(1280);

const links = () => [
  ...document.querySelectorAll('main a[href^="#/machines/"]'),
];

const order = () => links().map((link) => link.getAttribute("href"));

const peer = machine("desk", {
  kind: "windows",
  spoke: null,
  tailscale: {
    dns: "desk.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "windows",
  },
});

const search = async (query: string) => {
  await step(() => {
    const box = document.querySelector("main input[type=search]");

    if (box instanceof HTMLInputElement) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(box, query);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

describe("Topology", () => {
  test("narrows a large fleet by name without losing the hub or the way back", async () => {
    const local = machine("edge-7", { here: true });
    const fleet = Array.from({ length: 12 }, (_, i) => machine(`build-${i}`));
    await show("#/topology", [local, ...fleet, peer]);
    const before = order();
    expect(before).toHaveLength(14);

    await search(" DESK ");
    expect(order()).toEqual(["#/machines/edge-7", "#/machines/desk"]);
    expect(document.querySelector("figcaption")?.textContent).toContain(
      "1 Tailscale only"
    );
    await search("missing");
    expect(order()).toEqual([]);

    const clear = [...document.querySelectorAll("main button")].find(
      (button) => button.textContent === "Clear the search"
    );

    await step(() => {
      if (clear instanceof HTMLElement) {
        clear.click();
      }
    });
    expect(order()).toEqual(before);
  });

  test("keeps the keyboard order when an answer changes the snapshot order", async () => {
    const first = machine("lab-01");
    const second = machine("lab-1");

    await show("#/topology", [first, second]);
    const before = order();

    await show("#/topology", [
      second,
      { ...first, state: "offline", spoke: null },
    ]);
    expect(order()).toEqual(before);
  });

  test("keeps focus on the same machine when the fleet outgrows the switch", async () => {
    const fleet = Array.from({ length: 8 }, (_, i) => machine(`build-${i}`));
    await show("#/topology", fleet);
    const target = 'main a[href="#/machines/build-4"]';
    document.querySelector<HTMLAnchorElement>(target)?.focus();
    await show("#/topology", [...fleet, peer]);
    expect(document.activeElement?.matches(target)).toBe(true);
    await show("#/topology", fleet);
    expect(document.activeElement?.matches(target)).toBe(true);
  });

  test("links every machine once, including the hub itself and network-only peers", async () => {
    await show("#/topology", [
      peer,
      machine("edge-7", {
        here: true,
        host: {
          disks: [],
          ops: [],
          ports: [],
          processes: [],
          receivedAt: "2026-12-02T09:59:30Z",
          root: true,
          services: [],
          swap: null,
          updates: null,
        },
      }),
      machine("desk-wsl", { kind: "wsl", latencyMs: 0 }),
      machine("far-3", { latencyMs: 1284 }),
    ]);

    const details = new Map(
      links().map((link) => [link.getAttribute("href"), link.textContent])
    );

    expect(links()).toHaveLength(4);
    expect(details.get("#/machines/edge-7/network")).toContain("devbox hub");
    expect(details.get("#/machines/desk")).toContain("Tailscale only");
    expect(details.get("#/machines/desk")).toContain("Online");
    expect(details.get("#/machines/desk-wsl")).toContain("0 ms");
    expect(details.get("#/machines/far-3")).toContain("1,284 ms");
  });

  test("a hosted hub distinguishes T3 answers from an online peer that stopped reporting", async () => {
    const build = machine("build-2", {
      spoke: null,
      t3: {
        environmentId: "env-1",
        label: "T3 Code",
        latencyMs: 12,
        link: null,
        url: null,
        version: null,
      },
    });

    await show("#/topology", [build]);
    expect(links()).toHaveLength(1);
    expect(links()[0]?.textContent).toContain("T3 Code");
    expect(links()[0]?.textContent).toContain("12 ms");

    const remembered = {
      ...peer,
      name: build.name,
      lastHeard: "2026-12-02T09:59:30Z",
    };

    await show("#/topology", [remembered]);
    expect(links()[0]?.textContent).toContain("Not reporting");
    expect(links()[0]?.textContent).toContain("Online");
    expect(links()[0]?.textContent).not.toContain("12 ms");

    await show("#/topology", [{ ...remembered, state: "offline" }]);
    expect(links()[0]?.textContent).toContain("Offline");
    expect(links()[0]?.textContent).not.toContain("Tailscale only");
  });
});
