import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AddMachineSheet } from "@/components/add-machine";
import type { Machine } from "@/lib/machines";
import { INSTALL_URL } from "@/lib/recipe";

const KEY = "-pub-key-123";

const waiting: Machine = {
  apps: [],
  here: false,
  rex: null,
  kind: "computer",
  name: "edge-7",
  spoke: null,
  state: "online",
  t3: null,
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  },
  tunnel: null,
  vitals: null,
};

const sheet = (enroll: boolean, hubKey: string | null = KEY) =>
  renderToStaticMarkup(
    <AddMachineSheet enroll={enroll} hubKey={hubKey} machines={[waiting]} />
  );

describe("Add a machine", () => {
  test("a hub on Cloudflare makes a join code before it shows a command, with the first machine waiting filled in", () => {
    const html = sheet(true);

    expect(html).toContain("Make a command");
    expect(html).toContain('value="edge-7"');
    expect(html).not.toContain(INSTALL_URL);
  });

  test("a hub on a machine shows the command at once: install, name, the default agents, and trust in its key", () => {
    const html = sheet(false);

    for (const word of [
      INSTALL_URL,
      "edge-7",
      "claude,codex",
      `--trust=${KEY}`,
    ]) {
      expect(html).toContain(word);
    }

    expect(html).not.toContain("--join");
    expect(html).toContain("Copy command");
  });

  test("offers every agent and app, with the Agents server template's pressed", () => {
    const html = sheet(false);

    expect(html.match(/aria-pressed="true"/gu)?.length).toBe(4);
    expect(html.match(/aria-pressed="false"/gu)?.length).toBe(6);
  });

  test("never asks for a password", () => {
    expect(sheet(true)).not.toContain('type="password"');
    expect(sheet(false)).not.toContain('type="password"');
  });

  test("without a hub key, each hub says what to do", () => {
    expect(sheet(true, null)).toContain("HUB_KEY");
    expect(sheet(false, null)).toContain("Update devbox on the hub machine");
    expect(sheet(true, null)).not.toContain("Make a command");
  });
});
