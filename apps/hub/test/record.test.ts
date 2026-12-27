import { describe, expect, test } from "bun:test";

import {
  askerName,
  changeDays,
  changeDetail,
  changeRoute,
  changesFound,
  changeTitle,
  recordSchema,
} from "@/lib/record";
import type { Change } from "@/lib/record";
import { hrefOf } from "@/lib/route";

import { machine } from "./support/live-page";
import { project } from "./support/projects";
import { change } from "./support/record";
import { entriesOf, HUB } from "./support/table";

const READS = new Set(
  entriesOf(new URL("record.ts", HUB), "ABOUT").flatMap(([name, value]) =>
    value === "null," ? [name] : []
  )
);

const RECORDED = entriesOf(new URL("roles.ts", HUB), "LEAST").flatMap(
  ([name]) => (READS.has(name) ? [] : [name])
);

const titled = (action: string, about: Change["about"] = {}) =>
  changeTitle(change(1, { about, action }));

describe("what a change says it was", () => {
  test("has words for every action the hub writes down", () => {
    expect([...READS].toSorted()).toEqual([
      "board",
      "journal",
      "log",
      "project-log",
    ]);
    expect(RECORDED).toHaveLength(35);
    expect(
      RECORDED.filter((action) => titled(action).startsWith("Asked for"))
    ).toEqual([]);
  });

  test("quotes an action from a newer hub as it came", () => {
    expect(titled("defragment")).toBe("Asked for “defragment”");
  });

  test.each([
    ["deploy", { project: "shop" }, "Deploy shop"],
    [
      "deploy",
      { project: "shop", release: "12" },
      "Roll shop back to release 12",
    ],
    ["restart-unit", { unit: "caddy.service" }, "Restart caddy.service"],
    [
      "project-secret",
      { act: "write", name: "STRIPE_KEY", project: "shop" },
      "Set STRIPE_KEY of shop",
    ],
    [
      "project-secret",
      { act: "remove", name: "STRIPE_KEY", project: "shop" },
      "Remove STRIPE_KEY from shop",
    ],
    [
      "database",
      { act: "connect", database: "shop-db", project: "shop" },
      "Connect shop to shop-db",
    ],
    [
      "backup-database",
      { act: "restore", database: "shop-copy", from: "shop-db" },
      "Restore a backup of shop-db as shop-copy",
    ],
    [
      "add-person",
      { person: "example-dev", role: "member" },
      "Let example-dev in as a member",
    ],
    [
      "change-role",
      { person: "example-dev", role: "owner" },
      "Make example-dev an owner",
    ],
    [
      "remove-person",
      { person: "example-dev" },
      "Remove example-dev from the hub",
    ],
    [
      "add-invite",
      { invite: "friend@example.com", role: "member" },
      "Invite friend@example.com as a member",
    ],
    [
      "take-invite",
      { invite: "friend@example.com", role: "member" },
      "Take the invite for friend@example.com, as a member",
    ],
  ])("says %s of %o as %s", (action, about, title) => {
    expect(titled(action, about)).toBe(title);
  });

  test("names what a machine was given, and the backup a database came from", () => {
    expect(
      changeDetail(
        change(1, {
          about: { agents: "claude,codex", apps: "none", tools: "none" },
          action: "apply",
        })
      )
    ).toBe("Claude Code, Codex");
    expect(
      changeDetail(
        change(1, {
          about: { act: "restore", dump: "4f1c2d3e5a6b" },
          action: "backup-database",
        })
      )
    ).toBe("Backup 4f1c2d3e5a6b");
    expect(changeDetail(change(1))).toBeNull();
    expect(
      ["edge-7/web,edge-7/api", "none"].map((deploys) =>
        changeDetail(
          change(1, {
            about: { agent: "Codex", deploys },
            action: "add-agent-token",
          })
        )
      )
    ).toEqual([
      "May deploy web on edge-7 and api on edge-7",
      "May deploy nothing",
    ]);
  });
});

describe("who asked", () => {
  test("is a login, the id of an account without one, or an agent", () => {
    expect(askerName(change(1))).toBe("made-up-user");
    expect(
      askerName(change(1, { by: { id: "6262", kind: "person", login: "" } }))
    ).toBe("Account 6262");
    expect(askerName(change(1, { by: { kind: "agent" } }))).toBe("An agent");
    expect(
      askerName(change(1, { by: { id: "3", kind: "agent", name: "Codex" } }))
    ).toBe("Codex");
  });
});

const KNOWN = {
  machines: [machine("edge-7")],
  projects: [project("shop")],
};

const leadsTo = (over: Partial<Change>) => {
  const to = changeRoute(change(1, over), KNOWN);

  return to === null ? null : hrefOf(to);
};

describe("where a change leads", () => {
  test.each([
    [
      { about: { project: "shop" }, action: "deploy" },
      "#/projects/edge-7/shop/releases",
    ],
    [
      { about: { project: "shop" }, action: "backup-project" },
      "#/projects/edge-7/shop",
    ],
    [{ action: "update" }, "#/machines/edge-7/activity"],
    [{ action: "add-person", machine: null }, "#/settings/people"],
    [
      { action: "connect-cloudflare", machine: null },
      "#/integrations/cloudflare",
    ],
  ])("%o leads to %s", (over, href) => {
    expect(leadsTo(over)).toBe(href);
  });

  test.each([
    { about: { project: "gone" }, action: "remove-project" },
    { action: "update", machine: "gone-1" },
    { action: "reboot" },
  ])("%o leads nowhere", (over) => {
    expect(leadsTo(over)).toBeNull();
  });
});

const ROWS = [
  change(3, {
    about: { project: "shop" },
    action: "deploy",
    outcome: "refused",
  }),
  change(2, { by: { kind: "agent" }, machine: "core-4" }),
  change(1, { at: "2026-11-20T09:00:00.000Z" }),
];

const idsOf = (query: string) => changesFound(ROWS, query).map(({ id }) => id);

describe("the record's search", () => {
  test("looks at what was asked, who asked, where and how it ended", () => {
    expect(idsOf("  SHOP ")).toEqual([3]);
    expect(idsOf("agent")).toEqual([2]);
    expect(idsOf("core-4")).toEqual([2]);
    expect(idsOf("refused")).toEqual([3]);
    expect(idsOf("")).toEqual([3, 2, 1]);
    expect(idsOf("nothing like it")).toEqual([]);
  });
});

test("the record is cut into days", () => {
  const now = Date.parse("2026-12-02T10:00:00.000Z");

  expect(changeDays(ROWS, now).map(({ rows }) => rows.length)).toEqual([2, 1]);
});

test("an outcome this page does not know reads as not known", () => {
  const read = recordSchema.parse({
    next: null,
    rows: [{ ...change(1), outcome: "postponed" }],
  });

  expect(read.rows[0]?.outcome).toBe("unknown");
});
