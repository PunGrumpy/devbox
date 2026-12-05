import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AddMachineSheet } from "@/components/add-machine";
import { InstallProgress } from "@/components/install-log";
import { appendChunk, EMPTY_LOG } from "@/lib/install";
import type { Job } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { INSTALL_URL } from "@/lib/recipe";
import type { Progress, SheetEvent } from "@/lib/sheet";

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
  chosen: null,
  installed: null,
  runs: null,
  tunnel: null,
  vitals: null,
};

const installer: Machine = {
  ...waiting,
  here: true,
  name: "edge-1",
  spoke: "trusted",
};

const sheet = (
  enroll: boolean,
  hubKey: string | null = KEY,
  machines: readonly Machine[] = [waiting]
) =>
  renderToStaticMarkup(
    <AddMachineSheet enroll={enroll} hubKey={hubKey} machines={machines} />
  );

describe("Add a machine", () => {
  test("a hub on Cloudflare makes a join code before it shows a command, with the first machine waiting filled in", () => {
    const html = sheet(true);

    expect(html).toContain("Make a command");
    expect(html).toContain('value="edge-7"');
    expect(html).not.toContain(INSTALL_URL);
  });

  test("with no machine of yours that can install, says so and gives the command to paste there", () => {
    const html = sheet(false);

    expect(html).toContain("None of your machines can install it for you yet");
    expect(html).not.toContain(">Install<");
    expect(html).not.toContain("or install it from");
  });

  test("a hub on a machine shows the command at once: install, name, devbox's defaults, and trust in its key", () => {
    const html = sheet(false);

    for (const word of [
      INSTALL_URL,
      "edge-7",
      "claude,codex",
      "go,rust",
      `--trust=${KEY}`,
    ]) {
      expect(html).toContain(word);
    }

    expect(html).not.toContain("--join");
    expect(html).toContain("Copy command");
  });

  test("is one form: no tabs, no templates, every agent, app and tool with devbox's defaults pressed", () => {
    const html = sheet(false);

    expect(html.match(/aria-pressed="true"/gu)?.length).toBe(4);
    expect(html.match(/aria-pressed="false"/gu)?.length).toBe(18);
    expect(html).toContain("devbox&#x27;s defaults are ticked");
    expect(html).not.toContain("Reset to defaults");

    for (const name of ["Node.js", "uv", "Go", "Rust"]) {
      expect(html).toContain(name);
    }

    for (const gone of [
      "Over SSH",
      "On the machine<",
      "Agents server",
      "Web work",
      "Custom",
      'type="radio"',
    ]) {
      expect(html).not.toContain(gone);
    }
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

const JOB: Job = {
  installer: "edge-1",
  name: "edge-7",
  run: "20261203T101500Z-0a1b2c",
  target: "pun@edge-7.example.com",
};

const LOG = appendChunk(EMPTY_LOG, {
  code: null,
  endedAt: null,
  from: 0,
  lines: ["==> devbox", "==> node"],
  live: null,
  more: false,
  next: 20,
  status: "running",
});

const nothingDispatched = (event: SheetEvent) => {
  expect(event).toBeUndefined();
};

const progress = (phase: Progress) =>
  renderToStaticMarkup(
    <InstallProgress dispatch={nothingDispatched} phase={phase} />
  );

describe("Add a machine from one of yours", () => {
  test("starts there when a machine can install, with it picked, the paste command a link below, and no command to copy", () => {
    const html = sheet(true, KEY, [waiting, installer]);

    expect(html).toContain(">From<");
    expect(html).toMatch(/<option[^>]*value="edge-1"/u);
    expect(html).toContain(">Install<");
    expect(html).toContain("edge-1 connects over ssh");
    expect(html).toContain("No password is asked for");
    expect(html).toContain("or run this on the machine yourself");
    expect(html).not.toContain(INSTALL_URL);
    expect(html).not.toContain("Make a command");
    expect(html).not.toContain("Key file");
  });

  test("shows the log as it grows, and reads nothing it was not given", () => {
    const html = progress({
      job: JOB,
      kind: "installing",
      log: LOG,
      report: "none",
    });

    expect(html).toContain(
      "edge-1 is installing devbox on pun@edge-7.example.com as edge-7."
    );
    expect(html).toContain('role="log"');
    expect(html).toContain("==&gt; devbox\n==&gt; node");
    expect(html).not.toContain("Open edge-7");
  });

  test("shows a line still being written last, as it stands now", () => {
    const html = progress({
      job: JOB,
      kind: "installing",
      log: { ...LOG, live: "downloading bun 40%" },
      report: "none",
    });

    expect(html).toContain("==&gt; node\ndownloading bun 40%");
  });

  test("waits for the new machine to report, and leads nowhere until it does", () => {
    const html = progress({
      job: JOB,
      kind: "waiting",
      log: LOG,
      report: "none",
    });

    expect(html).toContain(
      "devbox is on edge-7. Waiting for its spoke to report to this hub…"
    );
    expect(html).not.toContain("Open edge-7");
  });

  test("a machine of that name that reported all through the install still leads to it, saying the page cannot tell", () => {
    const html = progress({
      job: JOB,
      kind: "waiting",
      log: LOG,
      report: "old",
    });

    expect(html).toContain(
      "devbox is on edge-7. A machine named edge-7 reported to this hub all through the install, so this page cannot tell its next report from the last."
    );
    expect(html).toContain("Open edge-7");
  });

  test("a failed install says why, as an alert, and offers to change and try again", () => {
    const html = progress({
      job: JOB,
      kind: "failed",
      log: LOG,
      reason:
        "The installer on pun@edge-7.example.com stopped with exit code 3.",
    });

    expect(html).toMatch(
      /role="alert"[^>]*>The installer on pun@edge-7.example.com stopped with exit code 3./u
    );
    expect(html).toContain("Change and try again");
  });

  test("once the new machine reports, the dialog leads to it", () => {
    const html = progress({ job: JOB, kind: "joined", log: LOG });

    expect(html).toContain("edge-7 reports to this hub.");
    expect(html).toContain('href="#/machines/edge-7"');
    expect(html).toContain("Open edge-7");
  });
});
