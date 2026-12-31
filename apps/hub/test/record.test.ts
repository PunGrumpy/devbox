import { describe, expect, test } from "bun:test";

import {
  askerName,
  changeDetail,
  changeRoute,
  changeTitle,
  recordSchema,
} from "@/lib/record";
import type { Change } from "@/lib/record";
import { hrefOf } from "@/lib/route";
import { SIGN_IN_FAILURES } from "@/lib/sign-in-ask";

import { machine } from "./support/machine";
import { project } from "./support/projects";
import { change } from "./support/record";
import { entriesOf, HUB } from "./support/table";

const READS = new Set(
  entriesOf(new URL("record.ts", HUB), "ABOUT").flatMap(([name, value]) =>
    value === "null," ? [name] : []
  )
);

const NOT_RECORDED = new Set([
  ...READS,
  "read-dotfiles",
  "setup-changes",
  "setups",
]);

const RECORDED = entriesOf(new URL("roles.ts", HUB), "LEAST").flatMap(
  ([name]) => (NOT_RECORDED.has(name) ? [] : [name])
);

const titled = (action: string, about: Change["about"] = {}) =>
  changeTitle(change(1, { about, action }));

const copied = (about: Change["about"]) =>
  changeDetail(change(1, { about, action: "copy" }));

describe("what a change says it was", () => {
  test("has words for every action the hub writes down", () => {
    expect([...READS].toSorted()).toEqual([
      "board",
      "connections",
      "journal",
      "log",
      "project-log",
    ]);
    expect(RECORDED).toHaveLength(56);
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
    ["backup-memory", { act: "run" }, "Back up agent memory"],
    [
      "backup-memory",
      { act: "turn-off" },
      "Turn off the backups of agent memory",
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
      { invite: "f…@example.com", role: "member" },
      "Invite f…@example.com as a member",
    ],
    [
      "take-invite",
      { invite: "f…@example.com", role: "member" },
      "Take the invite for f…@example.com, as a member",
    ],
    ["sign-in", { account: "claudeAgent_2" }, "Sign in to claudeAgent_2"],
    ["clean", { run: "20261229T100000000Z-new000" }, "Clear space"],
    ["aside", { act: "off" }, "Take a skill off"],
    ["aside", { act: "back" }, "Put a skill back"],
    ["link", { act: "link" }, "Link skills for more accounts"],
    ["link", { act: "unlink" }, "Take back linked skills"],
    ["add-dotfiles", { dotfiles: "Everyday" }, "Make dotfiles Everyday"],
    ["add-dotfiles", {}, "Make dotfiles with no name"],
    [
      "save-dotfiles",
      { dotfiles: "Everyday", version: "12" },
      "Save version 12 of dotfiles Everyday",
    ],
    ["remove-dotfiles", { dotfiles: "Everyday" }, "Remove dotfiles Everyday"],
    [
      "code-for-dotfiles",
      { dotfiles: "Everyday", version: "12" },
      "Make a one-time code for version 12 of dotfiles Everyday",
    ],
    [
      "take-dotfiles",
      { dotfiles: "Everyday", on: "edge-7", version: "12" },
      "Give version 12 of dotfiles Everyday to edge-7",
    ],
    ["add-setup", { setup: "Everyday" }, "Make setup Everyday"],
    ["change-setup", { setup: "Everyday" }, "Change setup Everyday"],
    ["remove-setup", { setup: "Everyday" }, "Stop sharing setup Everyday"],
    [
      "give",
      { machines: "edge-7,core-4", setup: "Everyday", things: "go" },
      "Give edge-7 and core-4 what setup Everyday has",
    ],
    ["give", { setup: "Everyday" }, "Give machines what setup Everyday has"],
    [
      "cancel-wait",
      { setup: "Everyday", things: "go" },
      "Take back a press for setup Everyday",
    ],
    [
      "given",
      { setup: "Everyday", things: "go", waited: "0" },
      "Get what waited in setup Everyday",
    ],
  ])("says %s of %o as %s", (action, about, title) => {
    expect(titled(action, about)).toBe(title);
  });

  test.each([
    [{}, null],
    [{ added: "go", left: "edge-7" }, "Adds go. No longer shared by edge-7"],
    [
      { dropped: "claude_work,codex_team,+24", name: "Mine" },
      "Now called Mine. Takes out claude_work, codex_team and 24 more",
    ],
    [
      { joined: "edge-7,core-4", kept: "rust" },
      "Kept for one machine: rust. Shared by edge-7 and core-4",
    ],
  ])("says of a change of a setup with %o %p", (about, detail) => {
    expect(
      changeDetail(
        change(1, {
          about: { setup: "Everyday", ...about },
          action: "change-setup",
        })
      )
    ).toBe(detail);
  });

  test.each([
    ["give", { things: "go,claude_work,+3" }, "go, claude_work and 3 more"],
    ["cancel-wait", { things: "go" }, "go"],
    [
      "given",
      { things: "go,jq", waited: String(26 * 60 * 60 * 1000) },
      "go and jq. 26h after the press",
    ],
  ])("says of %s with %o %p", (action, about, detail) => {
    expect(
      changeDetail(
        change(1, { action, about: { setup: "Everyday", ...about } })
      )
    ).toBe(detail);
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
    expect([
      copied({ accounts: "claude_work,codex_team", tools: "node" }),
      copied({ accounts: "claude_work" }),
      copied({ agents: "codex" }),
    ]).toEqual(["Node.js · 2 agent accounts", "1 agent account", "Codex"]);
    expect(
      changeDetail(
        change(1, {
          about: { act: "restore", dump: "4f1c2d3e5a6b" },
          action: "backup-database",
        })
      )
    ).toBe("Backup 4f1c2d3e5a6b");
    expect(
      changeDetail(
        change(1, {
          about: { act: "restore", snapshot: "9b8a7c6d" },
          action: "backup-memory",
        })
      )
    ).toBe("Backup 9b8a7c6d");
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
    expect(
      changeDetail(
        change(1, {
          about: {
            agent: "Codex",
            days: "90",
            deploys: "edge-7/web",
            machines: "edge-7,core-4",
          },
          action: "add-agent-token",
        })
      )
    ).toBe(
      "Reads edge-7 and core-4. May deploy web on edge-7. Ends after 90 days"
    );
    expect(
      changeDetail(
        change(1, {
          about: { agent: "Codex", days: "none" },
          action: "replace-agent-token",
        })
      )
    ).toBe("No end date");
  });
});

const cleared = (about: Change["about"]) =>
  changeDetail(change(1, { about, action: "clean" }));

describe("a clear in the record", () => {
  test("says how much came back, from what, and how many stayed", () => {
    expect(
      cleared({ back: "8100000000", stayed: "1", went: "worktrees:62,bun:1" })
    ).toBe("8.1 GB came back from 62 worktrees and bun. 1 stayed.");
    expect(cleared({ back: "400000", stayed: "0", went: "worktrees:1" })).toBe(
      "Under 1 MB came back from 1 worktree."
    );
  });

  test("says when nothing went, and how many stayed", () => {
    expect(cleared({ back: "0", stayed: "3", went: "none" })).toBe(
      "Nothing went. 3 stayed."
    );
  });

  test("has no more to say until the machine says how it went", () => {
    expect(cleared({ run: "20261229T100000000Z-new000" })).toBeNull();
  });

  test("reads a kind from a newer hub as it came, and no count it cannot read", () => {
    expect(
      cleared({ back: "2000000000", stayed: "x", went: "swift:1,npm:-1,go" })
    ).toBe("2 GB came back from swift.");
  });
});

const linked = (about: Change["about"]) =>
  changeDetail(change(1, { about, action: "link" }));

describe("a press that linked skills in the record", () => {
  test("says how many for how many accounts, and names none", () => {
    expect(linked({ accounts: "2", act: "link", skills: "61" })).toBe(
      "Linked 61 skills for 2 accounts."
    );
    expect(linked({ accounts: "1", act: "unlink", skills: "1" })).toBe(
      "Took back 1 skill from 1 account."
    );
    expect(linked({ accounts: "0", act: "link", skills: "0" })).toBe(
      "Nothing changed."
    );
  });

  test("has no more to say when the machine did not do it", () => {
    expect(linked({ act: "link" })).toBeNull();
  });
});

const ended = (about: Change["about"]) =>
  changeDetail(change(1, { about, action: "sign-in" }));

describe("a sign-in in the record", () => {
  test("says why nobody was signed in, for each way it ends", () => {
    const said = SIGN_IN_FAILURES.map((why) => ended({ why }));

    expect(said).not.toContain(null);
    expect(new Set(said).size).toBe(SIGN_IN_FAILURES.length);
  });

  test("says no more when somebody was, or for a reason from a newer hub", () => {
    expect([ended({}), ended({ why: "made-up" })]).toEqual([null, null]);
  });

  test("leads to the accounts of its machine", () => {
    expect(
      changeRoute(change(1, { action: "sign-in", machine: "edge-7" }), KNOWN)
    ).toEqual({ kind: "agents", machine: "edge-7" });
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
    [{ about: { act: "run" }, action: "backup-memory" }, "#/backups"],
    [{ action: "update" }, "#/machines/edge-7/activity"],
    [{ action: "copy" }, "#/machines/edge-7/activity"],
    [{ action: "add-person", machine: null }, "#/settings/people"],
    [
      { action: "connect-cloudflare", machine: null },
      "#/marketplace/cloudflare",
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

test("an outcome this page does not know reads as not known", () => {
  const read = recordSchema.parse({
    next: null,
    rows: [{ ...change(1), outcome: "postponed" }],
  });

  expect(read.rows[0]?.outcome).toBe("unknown");
});
