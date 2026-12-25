import { describe, expect, test } from "bun:test";

import type { Item } from "@/lib/attention";
import { looksOf, urgentCount } from "@/lib/look";
import type { Look } from "@/lib/look";
import type { Machine } from "@/lib/machines";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";

const untrusted = (name: string, at: string | null) =>
  ({
    kind: "untrusted",
    machine: name,
    severity: "info",
    at,
  }) satisfies Item;

const FAILED = project("shop", {
  deployment: { kept: null, live: "1", next: null },
  releases: [
    release("2", {
      endedAt: "2026-12-02T09:30:00Z",
      outcome: "failed",
      step: "check",
      why: "/healthz answered 503 for 60 seconds",
    }),
    release("1"),
  ],
});

const TAILNET_ONLY = {
  spoke: null,
  tailscale: {
    dns: "tablet.tail1234.ts.net",
    ip: "tailscale-ip-9",
    lastSeen: null,
    online: true,
    os: "android",
  },
} satisfies Partial<Machine>;

const nameOf = (look: Look) =>
  look.kind === "machine" ? look.machine.name : look.project.name;

describe("what needs a look", () => {
  test("is every item of every machine and every project that stands badly, newest first", () => {
    const looks = looksOf(
      [
        untrusted("edge-7", "2026-12-02T09:00:00Z"),
        untrusted("edge-9", "2026-12-02T09:45:00Z"),
      ],
      [machine("edge-7"), machine("edge-9")],
      [project("api"), FAILED, project("web", { running: false })]
    );

    expect(looks.map(nameOf)).toEqual(["edge-9", "shop", "edge-7", "web"]);
    expect(urgentCount(looks)).toBe(2);
  });

  test("says where a deploy failed, why, and what visitors get all the same", () => {
    const [look] = looksOf([], [machine("edge-7")], [FAILED]);

    expect(look).toMatchObject({
      sentence: "Release 2 failed at check.",
      severity: "urgent",
    });
    expect(look?.kind === "project" && look.detail).toContain("503");
    expect(look?.kind === "project" && look.detail).toContain("1");
  });

  test("leaves a project on an offline machine to its machine, and a device only on the tailnet out", () => {
    expect(
      looksOf(
        [untrusted("tablet", null)],
        [machine("tablet", TAILNET_ONLY)],
        [{ ...FAILED, online: false }]
      )
    ).toEqual([]);
  });
});
