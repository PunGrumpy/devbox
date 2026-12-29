import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { reportHere } from "@devbox/daemon/report.ts";
import { MOST_THREADS } from "@devbox/daemon/t3-reader.ts";
import { fleetSnapshot, Report } from "@devbox/machine/fleet.ts";
import {
  keepable,
  MAX_WORKSPACE_FRAME_BYTES,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import { agentLine, bytesOf } from "@devbox/machine/workspace.ts";
import { DateTime, Option, Schema } from "effect";

import { dataOf, recordUp, write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import { NEVER_RAN } from "./support/setups.ts";
import { answerOf } from "./support/spoke.ts";
import {
  databaseFile,
  halfLineOf,
  optionsFor,
  signedInCache,
  signedOutCache,
  T3_AT,
  writeT3,
} from "./support/t3.ts";
import type { FakeT3, FakeThread } from "./support/t3.ts";
import { joinTailnet } from "./support/tailnet.ts";

const baseOf = (m: FakeMachine) => path.join(m.home, ".t3");

const machineWith = (t3: FakeT3) => {
  const m = makeMachine();
  writeT3(baseOf(m), t3);

  return m;
};

const halfOf = async (m: FakeMachine) =>
  Schema.decodeUnknownSync(WorkspaceFrame)(await halfLineOf(m)).workspace;

const workOf = async (threads: readonly FakeThread[]) => {
  const { t3Work } = await halfOf(machineWith({ threads }));

  return t3Work;
};

const accountsOf = async (t3: FakeT3) => {
  const { accounts } = await halfOf(machineWith(t3));

  return accounts;
};

const minutesAgo = (minutes: number) =>
  new Date(Date.parse(T3_AT) - minutes * 60_000).toISOString();

const linked = (number: number, state: string | null, minutes: number) => ({
  number,
  linkedAt: minutesAgo(minutes),
  url: `https://github.com/acme-corp/billing/pull/${number}`,
  repository: "acme-corp/billing",
  snapshot: state === null ? null : { state },
});

const STATUSES: readonly (readonly [string, string, Omit<FakeThread, "id">])[] =
  [
    ["a thread with no run yet", "idle", {}],
    ["its last run completed", "idle", { runs: [{ status: "completed" }] }],
    ["its last run was stopped", "idle", { runs: [{ status: "interrupted" }] }],
    ["a run goes on", "running", { runs: [{ status: "running" }] }],
    ["a run gets ready", "running", { runs: [{ status: "preparing" }] }],
    ["a run is next in line", "running", { runs: [{ status: "queued" }] }],
    [
      "a message is held back, so nothing starts",
      "idle",
      {
        runs: [
          { status: "completed" },
          { status: "queued", payload: { queueHeld: true } },
        ],
      },
    ],
    [
      "it asks for an approval in the middle of a run",
      "waiting",
      { runs: [{ status: "running" }], requests: ["resolved", "pending"] },
    ],
    [
      "every question it asked was answered",
      "idle",
      { runs: [{ status: "completed" }], requests: ["resolved"] },
    ],
    [
      "it asks for a secret",
      "waiting",
      { items: [{ type: "secret_request", status: "waiting" }] },
    ],
    [
      "it asks to open a link, also after its run ended",
      "waiting",
      {
        runs: [{ status: "completed", requestedAt: minutesAgo(9) }],
        items: [{ type: "link_request", status: "waiting" }],
      },
    ],
    [
      "it asked to open a link, and a later run completed",
      "idle",
      {
        runs: [{ status: "completed", requestedAt: minutesAgo(1) }],
        items: [
          {
            type: "link_request",
            status: "waiting",
            updatedAt: minutesAgo(5),
          },
        ],
      },
    ],
    ["its last run failed", "failed", { runs: [{ status: "failed" }] }],
    [
      "a run after the failed one completed",
      "idle",
      { runs: [{ status: "failed" }, { status: "completed" }] },
    ],
    [
      "a run after the failed one was cancelled before it started",
      "failed",
      {
        runs: [{ status: "failed" }, { status: "cancelled", payload: {} }],
      },
    ],
    [
      "a subagent it started goes on after its run ended",
      "running",
      {
        runs: [{ status: "completed" }],
        items: [{ type: "subagent", status: "running" }],
      },
    ],
    [
      "it waits for a task in the background",
      "running",
      {
        runs: [{ status: "completed" }],
        tasks: [{ kind: "command", awaited: true }],
      },
    ],
    [
      "a server it left running in the background holds nothing up",
      "idle",
      { runs: [{ status: "completed" }], tasks: [{ kind: "command" }] },
    ],
    [
      "it only watches a pull request",
      "idle",
      {
        runs: [{ status: "completed" }],
        tasks: [{ kind: "monitor", awaited: false }],
      },
    ],
    [
      "the agent's own subagent, which has no runs, works",
      "running",
      { nodes: [{ kind: "root_turn", status: "running" }] },
    ],
  ];

describe("the status of a thread in T3 Code", () => {
  for (const [when, status, thread] of STATUSES) {
    test(`is ${status} when ${when}`, async () => {
      const work = await workOf([{ id: "t1", ...thread }]);

      expect(work?.threads.map((each) => each.status)).toEqual([status]);
      expect(work?.counts).toEqual({
        waiting: 0,
        running: 0,
        failed: 0,
        idle: 0,
        [status]: 1,
      });
    });
  }
});

describe("the threads a machine reports", () => {
  test("are those not settled, archived, deleted, in a deleted project or a side chat", async () => {
    const m = machineWith({
      projects: {
        p1: { title: "devbox" },
        gone: { title: "old", deleted: true },
      },
      threads: [
        { id: "kept" },
        { id: "kept-open", payload: { settledOverride: "active" } },
        { id: "settled", payload: { settledOverride: "settled" } },
        { id: "archived", archived: true },
        { id: "deleted", deleted: true },
        { id: "in-a-deleted-project", project: "gone" },
        { id: "side-chat", payload: { lineage: { sideChat: true } } },
      ],
    });

    const { t3Work } = await halfOf(m);
    expect(t3Work?.threads.map(({ id }) => id)).toEqual(["kept", "kept-open"]);
    expect(t3Work?.counts.idle).toBe(2);
  });

  test("have the account, the model, the project's own name and when they last changed", async () => {
    const m = machineWith({
      projects: { p1: { title: "acme-corp/billing" } },
      threads: [
        {
          id: "t1",
          title: "Move the invoices",
          updatedAt: minutesAgo(3),
          payload: {
            modelSelection: { instanceId: "claude_work", model: "opus" },
          },
        },
      ],
    });

    const { t3Work } = await halfOf(m);

    expect(t3Work?.threads).toEqual([
      {
        id: "t1",
        title: "Move the invoices",
        project: "billing",
        status: "idle",
        account: "claude_work",
        model: "opus",
        updatedAt: minutesAgo(3),
        pullRequest: null,
        parent: null,
      },
    ]);
  });

  test("name the thread that started them, as a subagent, a launch or from another machine, and not the one they were forked from", async () => {
    const work = await workOf([
      {
        id: "a-subagent",
        payload: {
          lineage: { parentThreadId: "p", relationshipToParent: "subagent" },
        },
      },
      { id: "b-launched", payload: { launchedFrom: { threadId: "q" } } },
      { id: "c-delegated", payload: { delegatedFrom: { threadId: "r" } } },
      {
        id: "d-fork",
        payload: {
          lineage: { parentThreadId: "s", relationshipToParent: "fork" },
        },
      },
    ]);

    expect(work?.threads.map(({ id, parent }) => [id, parent])).toEqual([
      ["a-subagent", "p"],
      ["b-launched", "q"],
      ["c-delegated", "r"],
      ["d-fork", null],
    ]);
  });

  test("carry their newest open pull request, else the newest, by its number and state alone", async () => {
    const work = await workOf([
      {
        id: "a",
        payload: {
          pullRequests: [
            linked(1, "open", 9),
            linked(2, "open", 5),
            linked(3, "merged", 1),
          ],
        },
      },
      {
        id: "b",
        payload: {
          pullRequests: [linked(4, "closed", 9), linked(5, "merged", 1)],
        },
      },
      { id: "c", payload: { pullRequests: [linked(6, null, 1)] } },
      { id: "d", payload: { pullRequests: [{ url: "no number" }] } },
    ]);

    expect(work?.threads.map(({ pullRequest }) => pullRequest)).toEqual([
      { number: 2, state: "open" },
      { number: 5, state: "merged" },
      { number: 6, state: "unknown" },
      null,
    ]);
  });

  test("are at most fifty, those that wait, run or failed first and then the latest, and the counts cover the rest", async () => {
    const work = await workOf([
      ...Array.from({ length: 60 }, (_, i) => ({
        id: `idle-${String(i).padStart(2, "0")}`,
        updatedAt: minutesAgo(i),
      })),
      {
        id: "failed",
        updatedAt: minutesAgo(900),
        runs: [{ status: "failed" }],
      },
      {
        id: "running",
        updatedAt: minutesAgo(901),
        runs: [{ status: "running" }],
      },
      { id: "waiting", updatedAt: minutesAgo(902), requests: ["pending"] },
    ]);

    const ids = work?.threads.map(({ id }) => id) ?? [];
    expect(ids).toHaveLength(MOST_THREADS);
    expect(ids.slice(0, 5)).toEqual([
      "waiting",
      "running",
      "failed",
      "idle-00",
      "idle-01",
    ]);
    expect(ids.at(-1)).toBe("idle-46");
    expect(work?.counts).toEqual({
      waiting: 1,
      running: 1,
      failed: 1,
      idle: 60,
    });
  });

  test("are none, with the reason, when T3 Code's database is one devbox does not know", async () => {
    const changed = machineWith({ threads: [{ id: "t1" }] });
    const db = new Database(databaseFile(baseOf(changed)));
    db.run(
      "ALTER TABLE orchestration_v2_projection_runs RENAME COLUMN status TO state"
    );
    db.close();

    const elsewhere = makeMachine();
    write(
      path.join(baseOf(elsewhere), "userdata", "server-runtime.json"),
      JSON.stringify({ pid: process.pid })
    );

    const halves = await Promise.all([changed, elsewhere].map(halfOf));

    const unknown = {
      threads: [],
      counts: {},
      unread: "unknown-database",
    };

    expect(halves.map(({ t3Work }) => t3Work)).toEqual([unknown, unknown]);
  });

  test("are none, with the reason, when the database cannot be read, and the rest of the half still goes out", async () => {
    const m = machineWith({});
    writeFileSync(databaseFile(baseOf(m)), "not a database".repeat(400));
    const half = await halfOf(m);

    expect(half.t3Work).toEqual({
      threads: [],
      counts: {},
      unread: "unreadable",
    });
    expect(half.devbox?.version).toBe("0.1.0");
  });

  test("are not said at all while no T3 Code runs, since what its database says of them is old", async () => {
    const threads = [{ id: "t1", runs: [{ status: "running" }] }];

    const halves = await Promise.all(
      [null, 2 ** 22 + 1].map(
        async (pid) => await halfOf(machineWith({ threads, pid }))
      )
    );

    expect(halves.map((half) => "t3Work" in half)).toEqual([false, false]);
  });

  test("come from the T3 Code devbox set up, wherever that keeps its data", async () => {
    const m = makeMachine();
    const data = dataOf(m);
    write(
      path.join(m.home, ".config", "devbox", "machine.json"),
      JSON.stringify({ data, baseDir: path.join(data, ".t3") })
    );
    write(
      path.join(data, ".local", "lib", "node_modules", "t3", "package.json"),
      JSON.stringify({ version: "0.2.0" })
    );
    writeT3(baseOf(m), { threads: [{ id: "of-another-t3" }] });
    writeT3(path.join(data, ".t3"), { threads: [{ id: "of-this-t3" }] });

    const { t3Work } = await halfOf(m);

    expect(t3Work?.threads.map(({ id }) => id)).toEqual(["of-this-t3"]);
  });
});

const homed = (
  config: Schema.Json,
  over: Readonly<Record<string, Schema.Json>> = {}
) => ({ driver: "claudeAgent", config, ...over });

describe("the accounts a machine reports", () => {
  test("are those set up and enabled, with one that is signed out or was never looked at told apart", async () => {
    const accounts = await accountsOf({
      settings: {
        providerInstances: {
          claude_work: { driver: "claudeAgent", displayName: "Work" },
          claude_home: { driver: "claudeAgent", displayName: "Home" },
          claude_new: { driver: "claudeAgent", displayName: "New" },
          claude_off: { driver: "claudeAgent", enabled: false },
          codex: { driver: "codex", enabled: false },
          broken: { displayName: "no driver" },
        },
      },
      caches: {
        claude_work: signedInCache("claudeAgent"),
        claude_home: signedOutCache("claudeAgent"),
        claude_off: signedInCache("claudeAgent"),
        codex: signedInCache("codex"),
      },
    });

    expect(accounts).toEqual([
      {
        id: "claude_work",
        driver: "claudeAgent",
        name: "Work",
        home: "default",
        plan: "Claude Max Subscription",
        signedIn: true,
        limits: [
          {
            label: "Session",
            usedPercent: 12,
            resetsAt: "2026-12-28T12:00:00.000Z",
          },
          {
            label: "Weekly",
            usedPercent: 96,
            resetsAt: "2027-01-01T00:00:00.000Z",
          },
        ],
        checkedAt: T3_AT,
      },
      {
        id: "claude_home",
        driver: "claudeAgent",
        name: "Home",
        home: "default",
        plan: null,
        signedIn: false,
        limits: [],
        checkedAt: T3_AT,
      },
      {
        id: "claude_new",
        driver: "claudeAgent",
        name: "New",
        home: "default",
        plan: null,
        signedIn: null,
        limits: [],
        checkedAt: null,
      },
    ]);
  });

  test("say their colour, and which home they sign in to but never its path", async () => {
    const { accounts, copying } = await halfOf(
      machineWith({
        settings: {
          providerInstances: {
            claudeAgent: homed({ homePath: " " }, { accentColor: "#2563eb" }),
            claude_ours: homed({ homePath: "~/.agent-accounts/claude_ours" }),
            claude_swapped: homed({
              homePath: "~/.agent-accounts/claude_ours",
            }),
            claude_theirs: homed(
              { homePath: "/srv/acme-corp/claude" },
              { accentColor: "blue" }
            ),
            claude_env: homed(
              {},
              { environment: [{ name: "CLAUDE_CONFIG_DIR", value: "/srv/x" }] }
            ),
            codex_shadow: {
              driver: "codex",
              config: {
                homePath: "~/.agent-accounts/codex_shadow",
                shadowHomePath: "/srv/y",
              },
            },
            cursor: { driver: "cursor", accentColor: "#000000" },
            claude_off: homed({}, { enabled: false }),
          },
        },
      })
    );

    expect(
      accounts?.map(({ color = null, home = null, id }) => [id, color, home])
    ).toEqual([
      ["claudeAgent", "#2563eb", "default"],
      ["claude_ours", null, "account"],
      ["claude_swapped", null, null],
      ["claude_theirs", null, null],
      ["claude_env", null, null],
      ["codex_shadow", null, null],
      ["cursor", "#000000", null],
    ]);
    expect(copying).toEqual({
      off: ["claude_off"],
      signsIn: true,
      unlisted: 0,
    });
    expect(JSON.stringify(accounts)).not.toContain("/");
  });

  test("take in the ones T3 Code runs though its settings do not name them, once the agent is installed", async () => {
    const accounts = await accountsOf({
      caches: {
        claudeAgent: signedInCache("claudeAgent"),
        codex: { ...signedOutCache("codex"), installed: false },
        cursor: { ...signedOutCache("cursor"), enabled: false },
        claude_removed: signedInCache("claudeAgent"),
      },
    });

    expect(accounts?.map(({ id, name }) => [id, name])).toEqual([
      ["claudeAgent", "claudeAgent"],
    ]);
  });

  test("take nothing from what T3 Code kept of another agent under the same id, nor a limit they cannot read", async () => {
    const accounts = await accountsOf({
      settings: {
        providerInstances: {
          main: { driver: "codex" },
          odd: { driver: "claudeAgent" },
        },
      },
      caches: {
        main: signedInCache("claudeAgent"),
        odd: signedInCache("claudeAgent", {
          usageLimits: {
            windows: [
              { label: "Weekly", usedPercent: -3 },
              { label: "Session", usedPercent: "12" },
              "a window",
            ],
          },
        }),
      },
    });

    expect(
      accounts?.map(({ id, limits, signedIn }) => [id, signedIn, limits])
    ).toEqual([
      ["main", null, []],
      ["odd", true, [{ label: "Weekly", usedPercent: 0, resetsAt: null }]],
    ]);
  });

  test("are said while T3 Code is stopped, and not where it never ran", async () => {
    const stopped = await halfOf(
      machineWith({ pid: null, caches: { codex: signedInCache("codex") } })
    );

    expect(stopped.accounts?.map(({ id }) => id)).toEqual(["codex"]);

    const never = await halfOf(makeMachine());
    expect(never).not.toHaveProperty("accounts");
    expect(never.copying).toEqual(NEVER_RAN.copying);
  });
});

const TOKEN = `ghp_${"a1B2".repeat(9)}`;

const PRIVATE = [
  "someone@example.com",
  "org-0f1e2d3c",
  "acme-corp",
  "/srv/work",
  "delete the customer table",
  TOKEN,
];

describe("what never leaves the machine", () => {
  test("no email, message, path, organisation or token is in the half or a spoke's report, wherever T3 Code keeps it", async () => {
    const all = PRIVATE.join(" ");

    const m = machineWith({
      projects: { p1: { title: "acme-corp/billing", root: "/srv/work/b" } },
      threads: [
        {
          id: "t1",
          title: `Mail someone@example.com with ${TOKEN} about it`,
          payload: {
            branch: all,
            worktreePath: "/srv/work/b",
            preview: all,
            modelSelection: { instanceId: "main", model: "opus", options: all },
            delegatedFrom: { threadId: "p", title: all, environmentId: all },
            pullRequests: [
              {
                number: 7,
                url: "https://github.com/acme-corp/billing/pull/7",
                snapshot: { state: "open", title: all, author: all },
              },
            ],
          },
          runs: [{ status: "failed", payload: { startedAt: all, error: all } }],
          items: [
            { type: "secret_request", status: "waiting", payload: { all } },
          ],
          tasks: [{ kind: "command", command: all, description: all }],
        },
      ],
      settings: {
        providerInstances: {
          main: {
            driver: "claudeAgent",
            displayName: "Work (someone@example.com)",
            config: { homePath: "/srv/work/.claude", token: TOKEN },
          },
        },
      },
      caches: {
        main: signedInCache("claudeAgent", {
          displayName: all,
          message: all,
          auth: {
            status: "authenticated",
            label: "Max of someone@example.com",
            email: "someone@example.com",
            workspaceId: "org-0f1e2d3c",
          },
        }),
      },
    });

    const { value: report } = await runWith(
      m,
      reportHere({ ...optionsFor(m), kind: "vm", trusts: () => [] }, null)
    );

    for (const text of [await halfLineOf(m), report]) {
      expect(text).toContain("Mail [redacted] with [redacted] about it");
      expect(text).toContain("Work ([redacted])");
      expect(PRIVATE.filter((secret) => text.includes(secret))).toEqual([]);
    }
  });

  test("a title keeps to one line and a length, cut after a secret in it is hidden and never inside a character", async () => {
    const work = await workOf([
      { id: "a", title: `${"x".repeat(100)} ${TOKEN}` },
      { id: "b", title: "🚚".repeat(300) },
      { id: "c", title: "two\n\tlines \u001B[31mred" },
    ]);

    const titles = work?.threads.map(({ title }) => title) ?? [];
    expect(titles[0]).not.toContain("ghp_");
    expect(titles[1]).toBe(`${"🚚".repeat(119)}…`);
    expect(titles[2]).toBe("two lines red");
  });
});

describe("a spoke a hub asks", () => {
  test("answers with the same threads and accounts as the workspace's half, which reach the hub's snapshot", async () => {
    const m = machineWith({
      threads: [{ id: "t1", runs: [{ status: "failed" }] }, { id: "t2" }],
      caches: { codex: signedOutCache("codex") },
    });

    const { accounts, t3Work } = await answerOf(m);
    const half = await halfOf(m);

    expect({ accounts, t3Work }).toEqual({
      accounts: half.accounts,
      t3Work: half.t3Work,
    });

    const { value: frame } = await runWith(
      m,
      reportHere({ ...optionsFor(m), kind: "vm", trusts: () => [] }, null)
    );

    const now = DateTime.makeUnsafe(T3_AT);
    const report = Schema.decodeUnknownSync(Report)(frame);

    const [machine] = fleetSnapshot(
      [{ report, receivedAt: now }],
      now
    ).machines;

    expect(machine?.t3Work).toEqual(half.t3Work);
    expect(machine?.accounts).toEqual(half.accounts);
  });
});

describe("T3 Code's own files", () => {
  test("stay as they are while its server writes them", async () => {
    const m = machineWith({
      threads: [{ id: "t1" }],
      settings: { providerInstances: {} },
      caches: { codex: signedInCache("codex") },
    });

    const file = databaseFile(baseOf(m));
    const server = new Database(file);
    server.run(
      "UPDATE orchestration_v2_projection_threads SET title = 'just now'"
    );

    const read = () =>
      [file, `${file}-wal`].map((each) => Bun.hash(readFileSync(each)));

    const before = read();
    const { t3Work } = await halfOf(m);
    expect(t3Work?.threads[0]?.title).toBe("just now");
    expect(read()).toEqual(before);
    server.close();
  });
});

const crowded = (title: string, m = makeMachine()) => {
  writeT3(baseOf(m), {
    threads: Array.from({ length: 70 }, (_, i) => ({
      id: `thread:delegated-task:${String(i).padStart(3, "0")}:${"0f1e2d3c-".repeat(11)}`,
      title: `${i} ${title}`,
      updatedAt: minutesAgo(i),
      runs: i % 2 === 0 ? [{ status: "running" }] : [],
      payload: {
        lineage: {
          parentThreadId: `parent-${"0f1e2d3c-".repeat(12)}`,
          relationshipToParent: "subagent",
        },
        modelSelection: { instanceId: "claude_work", model: "claude-opus-5-6" },
        pullRequests: [{ number: 1200 + i, snapshot: { state: "open" } }],
      },
    })),
    caches: Object.fromEntries(
      ["claudeAgent", "codex", "cursor"].map((id) => [id, signedInCache(id)])
    ),
  });

  recordUp(m);
  const runs = path.join(dataOf(m), ".devbox-logs", "runs");
  mkdirSync(runs, { recursive: true });

  for (const n of [1, 2, 3, 4, 5]) {
    const id = `20261228T08000${n}000Z-00000${n}`;
    write(
      path.join(runs, `${id}.json`),
      JSON.stringify({ what: "apply", startedAt: `2026-12-28T08:00:0${n}Z` })
    );
    write(
      path.join(runs, `${id}.log`),
      Array.from({ length: 20 }, (_, i) => `${n}-${i} ${title}\n`).join("")
    );
    write(
      path.join(runs, `${id}.exit`),
      JSON.stringify({ code: 0, endedAt: `2026-12-28T08:01:0${n}Z` })
    );
  }

  return m;
};

const TITLES = {
  short: "Fix it",
  "as long as T3 Code writes them":
    "Show every coding agent on one page and say who waits for a person",
  long: "word ".repeat(60),
  wide: "ย้ายฐานข้อมูล ✔ ".repeat(30),
};

const withAccounts = (n: number) => {
  const m = crowded(TITLES.wide);

  const ids = Array.from({ length: n }, (_, i) => `claudeAgent_team-${i}`);

  write(
    path.join(baseOf(m), "userdata/settings.json"),
    JSON.stringify({
      providerInstances: Object.fromEntries(
        ids.map((id) => [
          id,
          {
            accentColor: "#2563eb",
            config: { homePath: `~/.agent-accounts/${id}` },
            displayName: `The team ${id}`,
            driver: "claudeAgent",
          },
        ])
      ),
    })
  );

  for (const id of ids) {
    write(
      path.join(baseOf(m), `caches/${id}.json`),
      JSON.stringify(signedInCache("claudeAgent"))
    );
  }

  return m;
};

const reportOf = async (m: FakeMachine) => {
  const { value } = await runWith(
    m,
    reportHere({ ...optionsFor(m), kind: "vm", trusts: () => [] }, null)
  );

  expect(keepable(value)).toBe(true);

  return Schema.decodeUnknownSync(Report)(value);
};

describe("a half and a report with more threads and run lines than fit", () => {
  for (const [length, title] of Object.entries(TITLES)) {
    test(`devboxd takes the half with ${length} titles, which keeps threads and the newest run's lines`, async () => {
      const line = await halfLineOf(crowded(title));
      expect(bytesOf(line)).toBeLessThanOrEqual(MAX_WORKSPACE_FRAME_BYTES);
      expect(agentLine(line).kind).toBe("half");

      const { accounts, runs, t3Work } =
        Schema.decodeUnknownSync(WorkspaceFrame)(line).workspace;

      expect(t3Work?.counts).toEqual({
        waiting: 0,
        running: 35,
        failed: 0,
        idle: 35,
      });
      expect(t3Work?.threads.length).toBeGreaterThanOrEqual(20);
      expect(t3Work?.threads[0]?.title).toStartWith("0 ");
      expect(accounts).toHaveLength(3);
      expect(runs?.[0]?.tail.length).toBeGreaterThanOrEqual(10);
    });

    test(`a hub of any age keeps a spoke's report with ${length} titles`, async () => {
      const m = crowded(title);

      const { value: frame } = await runWith(
        m,
        reportHere({ ...optionsFor(m), kind: "vm", trusts: () => [] }, null)
      );

      expect(keepable(frame)).toBe(true);
      const { accounts, t3Work } = Schema.decodeUnknownSync(Report)(frame);
      expect(t3Work?.counts).toMatchObject({ running: 35, idle: 35 });
      expect(t3Work?.threads.length).toBeGreaterThanOrEqual(2);
      expect(accounts).toHaveLength(3);
    });
  }

  test("a report names every account though it has no room for what each has left, and says how many it had to leave out", async () => {
    const ten = await reportOf(withAccounts(10));
    expect(ten.accounts).toHaveLength(13);
    expect(ten.copying?.unlisted).toBe(0);
    expect(ten.accounts?.at(-1)?.signedIn).toBe(true);

    const forty = await reportOf(withAccounts(40));
    const listed = forty.accounts?.length ?? 0;
    expect(listed).toBeGreaterThan(8);
    expect(listed + (forty.copying?.unlisted ?? 0)).toBe(43);
  });

  test("a report on a large tailnet still has the threads, the runs and what the doctor found, and is short without its devices", async () => {
    const m = crowded(TITLES.short);
    joinTailnet(m, 200);

    const doctor = {
      checkedAt: T3_AT,
      failed: [{ check: "part.1", status: "FAIL", detail: "It is off." }],
    };

    const { value: frame } = await runWith(
      m,
      reportHere(
        {
          ...optionsFor(m),
          doctor: () => Option.some(doctor),
          kind: "vm",
          trusts: () => [],
        },
        null
      )
    );

    const report = Schema.decodeUnknownSync(Report)(frame);
    expect(report.tailnet?.peers).toHaveLength(200);
    expect(report.doctor).toEqual(doctor);
    expect(report.runs).toHaveLength(5);
    expect(report.t3Work?.threads.length).toBeGreaterThanOrEqual(2);
    expect(
      keepable(Schema.encodeSync(Report)({ ...report, tailnet: null }))
    ).toBe(true);
  });
});
