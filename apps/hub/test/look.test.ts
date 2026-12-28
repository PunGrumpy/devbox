import { describe, expect, test } from "bun:test";

import type { Waiting } from "@/lib/access";
import type { Item } from "@/lib/attention";
import { idOf, looksOf, urgentCount } from "@/lib/look";
import type { Look } from "@/lib/look";
import type { Machine, Snapshot } from "@/lib/machines";
import type { Project } from "@/lib/projects";

import { machine } from "./support/machine";
import { brokenPlace, placeOf } from "./support/places";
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

const NOW = Date.parse("2026-12-02T10:00:00Z");

const saidWithoutActs = (looks: readonly Look[]) =>
  looks.map(({ at, severity, ...look }) =>
    look.kind === "project"
      ? {
          at,
          severity,
          detail: look.detail,
          project: { machine: look.project.machine, name: look.project.name },
          sentence: look.sentence,
          trouble: look.trouble,
        }
      : { at, severity }
  );

const nameOf = (look: Look) => {
  switch (look.kind) {
    case "database": {
      return look.database.name;
    }

    case "machine": {
      return look.machine.name;
    }

    case "notice-place": {
      return look.place.name;
    }

    case "project": {
      return look.project.name;
    }

    case "requests": {
      return look.sentence;
    }

    default: {
      return look satisfies never;
    }
  }
};

const backedUp = (at: string) =>
  project("shop", {
    backup: { last: { at, last: "ok" }, running: false },
    data: [{ path: "/data", volume: "devbox-shop-data-1" }],
  });

const waiting = (id: string, login: string, askedAt: string) =>
  ({
    id,
    login,
    askedAt,
    expiresAt: "2026-12-20T10:00:00Z",
    note: "",
  }) satisfies Waiting;

const asked = (requests: readonly Waiting[]) =>
  looksOf({
    items: [],
    machines: [machine("edge-7")],
    now: NOW,
    projects: [],
    requests,
  });

describe("what needs a look", () => {
  test("is every item of every machine and every project that stands badly, newest first", () => {
    const looks = looksOf({
      items: [
        untrusted("edge-7", "2026-12-02T09:00:00Z"),
        untrusted("edge-9", "2026-12-02T09:45:00Z"),
      ],
      machines: [machine("edge-7"), machine("edge-9")],
      now: NOW,
      projects: [project("api"), FAILED, project("web", { running: false })],
    });

    expect(looks.map(nameOf)).toEqual(["edge-9", "shop", "edge-7", "web"]);
    expect(urgentCount(looks)).toBe(2);
  });

  test("is one row for everybody who asked to join, however many, since the longest wait", () => {
    const jo = waiting("7", "octo-friend", "2026-12-02T09:00:00Z");
    const sam = waiting("8", "", "2026-12-02T09:30:00Z");

    expect(asked([jo, sam])).toMatchObject([
      {
        at: jo.askedAt,
        sentence: "2 people ask to join.",
        severity: "warning",
      },
    ]);
    expect(asked([jo])).toMatchObject([
      { sentence: "octo-friend asks to join." },
    ]);
    expect(asked([sam])).toMatchObject([
      { sentence: "GitHub id 8 asks to join." },
    ]);
    expect(asked([])).toEqual([]);
  });

  test("says where a deploy failed, why, and what visitors get all the same", () => {
    const [look] = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      projects: [FAILED],
    });

    expect(look).toMatchObject({
      sentence: "Release 2 failed at check.",
      severity: "urgent",
    });
    expect(look?.kind === "project" && look.detail).toContain("503");
    expect(look?.kind === "project" && look.detail).toContain("1");
  });

  test("leaves a project on an offline machine to its machine, and a device only on the tailnet out", () => {
    expect(
      looksOf({
        items: [untrusted("tablet", null)],
        machines: [machine("tablet", TAILNET_ONLY)],
        now: NOW,
        projects: [{ ...FAILED, online: false }],
      })
    ).toEqual([]);
  });

  test("says both that a project is down and that its last deploy failed", () => {
    const down = {
      ...FAILED,
      watch: {
        days: [],
        since: "2026-12-02T09:50:00Z",
        up: false,
        why: "/healthz answered 502",
      },
    };

    const looks = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      projects: [down],
    });

    expect(looks).toMatchObject([
      { at: "2026-12-02T09:50:00Z", sentence: "Not answering." },
      { sentence: "Release 2 failed at check." },
    ]);
    expect(new Set(looks.map(idOf)).size).toBe(2);
  });

  test("takes a private repo without its key for a warning, not a failure", () => {
    const looks = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      projects: [
        project("shop", {
          deployKey: "ssh-ed25519 made-up",
          deployment: { kept: null, live: null, next: null },
          releases: [
            release("1", {
              outcome: "failed",
              step: "build",
              why: "git could not read it. Add the project's deploy key to the repo",
            }),
          ],
          source: {
            branch: "main",
            kind: "repo",
            url: "git@github.com:example/shop",
          },
        }),
      ],
    });

    expect(looks).toMatchObject([{ severity: "warning", trouble: "locked" }]);
    expect(urgentCount(looks)).toBe(0);
  });

  test("takes the hub's word for a project the page has not read", () => {
    const troubles = {
      "edge-7": [
        { live: "1", project: "shop", release: "2", trouble: "failed" },
        {
          project: "web",
          since: "2026-12-02T09:00:00Z",
          trouble: "down",
          why: "nothing answers on port 3000",
        },
      ],
      "edge-9": [
        { live: null, project: "api", release: "4", trouble: "failed" },
      ],
    } satisfies Snapshot["projectTroubles"];

    const on = [machine("edge-7"), machine("edge-9", { state: "offline" })];

    const unread = looksOf({
      items: [],
      machines: on,
      now: NOW,
      projects: [],
      troubles,
    });

    expect(unread).toMatchObject([
      {
        detail: "Nothing answers on port 3000. Visitors may get an error.",
        project: { machine: "edge-7", name: "web" },
      },
      {
        detail: "Visitors still get release 1, as before.",
        sentence: "Release 2 failed.",
      },
    ]);
    expect(urgentCount(unread)).toBe(2);

    expect(
      looksOf({
        items: [],
        machines: on,
        now: NOW,
        projects: [project("shop"), project("web")],
        troubles,
      })
    ).toEqual([]);
  });

  test("warns of a backup that failed, on the project's word or the hub's, beside what else is wrong", () => {
    const failed = {
      at: "2026-12-02T03:40:00Z",
      workedAt: "2026-11-30T10:00:00Z",
    };

    const read = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      projects: [
        {
          ...FAILED,
          data: [{ path: "/data", volume: "devbox-shop-data-1" }],
          backup: { last: { last: "failed", ...failed }, running: false },
        },
      ],
    });

    const unread = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      projects: [],
      troubles: {
        "edge-7": [{ project: "shop", trouble: "backup", ...failed }],
      },
    });

    expect(read.map(({ severity }) => severity)).toEqual(["urgent", "warning"]);
    expect(unread).toMatchObject([
      {
        detail:
          "The last one that worked was 2d ago. Run sudo journalctl -u devboxd on edge-7 to see why.",
        sentence: "Its last backup failed.",
        severity: "warning",
        trouble: "backup",
      },
    ]);
    expect(saidWithoutActs(read.slice(1))).toEqual(saidWithoutActs(unread));
  });

  test("takes the hub's word that backups stopped working, until one works again", () => {
    const worked = "2026-11-29T10:00:00Z";

    const troubles = {
      "edge-7": [{ project: "shop", trouble: "stale", workedAt: worked }],
    } satisfies Snapshot["projectTroubles"];

    const looked = (projects: readonly Project[]) =>
      looksOf({
        items: [],
        machines: [machine("edge-7")],
        now: NOW,
        projects,
        troubles,
      });

    const unread = looked([]);

    expect(unread).toMatchObject([
      {
        at: null,
        detail: "Run sudo journalctl -u devboxd on edge-7 to see why.",
        sentence: "No backup has worked for 3d.",
        severity: "warning",
        trouble: "stale",
      },
    ]);
    expect(saidWithoutActs(looked([backedUp(worked)]))).toEqual(
      saidWithoutActs(unread)
    );
    expect(looked([backedUp("2026-12-02T09:00:00Z")])).toEqual([]);
  });

  test("says that no backup has worked yet, and takes one that failed without a time", () => {
    const looks = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      projects: [],
      troubles: {
        "edge-7": [
          { project: "shop", trouble: "stale", workedAt: null },
          { at: null, project: "web", trouble: "backup", workedAt: null },
        ],
      },
    });

    expect(looks).toMatchObject([
      { at: null, sentence: "No backup has worked yet." },
      { at: null, sentence: "Its last backup failed." },
    ]);
  });
});

describe("a place the hub's notices do not reach", () => {
  test("is one thing to look at, and one that works or was never sent to is none", () => {
    const looks = looksOf({
      items: [],
      machines: [machine("edge-7")],
      now: NOW,
      places: [
        placeOf("1"),
        placeOf("2", { last: null }),
        brokenPlace("3", "Discord did not answer.", { name: "On call" }),
      ],
      projects: [],
    });

    expect(looks.map((look) => [look.severity, nameOf(look)])).toEqual([
      ["warning", "On call"],
    ]);
  });
});
