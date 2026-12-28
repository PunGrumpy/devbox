import { describe, expect, test } from "bun:test";

import {
  asksOf,
  cannotTake,
  pickedKeys,
  restartsFor,
  setupCopy,
} from "@/lib/copy-setup";
import type { SetupCopy } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { refsOf } from "@/lib/skills";

import { account, edge, setUp } from "./support/copying";
import { machine } from "./support/machine";

const run = (what: string, status: string) => ({
  endedAt: status === "running" ? null : "2026-12-02T10:00:00Z",
  id: "20261202-095900-aaaa",
  startedAt: "2026-12-02T09:59:00Z",
  tail: [],
  status,
  what,
});

const rowsOf = ({ groups }: SetupCopy) => groups.flatMap(({ rows }) => rows);

const standOf = (copy: SetupCopy, key: string) =>
  rowsOf(copy).find((row) => row.key === key)?.stand;

const without = (...keys: readonly string[]) => new Set(keys);

const bare = (over: Partial<Machine> = {}) => setUp("build-2", {}, over);

describe("a copy to a machine with nothing", () => {
  const copy = setupCopy(edge(), bare());

  test("brings every agent, app, tool, skill and account, in the order the first machine has them", () => {
    expect(copy.verdict).toBe("differs");
    expect(pickedKeys(copy)).toEqual([
      "agents/claude",
      "agents/codex",
      "apps/t3",
      "apps/herdr",
      "tools/node",
      "tools/go",
      "skills/acme/skills",
      "skills/vercel/turborepo@turborepo",
      "accounts/claudeAgent_2",
      "accounts/codex_1",
    ]);
  });

  test("asks for them in one request, the accounts with their colour and no home", () => {
    const [ask, ...others] = asksOf(copy, false);

    expect(others).toEqual([]);
    expect(ask).toStrictEqual({
      accounts: [
        {
          color: "#7c3aed",
          driver: "claudeAgent",
          id: "claudeAgent_2",
          name: "Work",
        },
        {
          color: "#7c3aed",
          driver: "codex",
          id: "codex_1",
          name: "Night shift",
        },
      ],
      agents: ["claude", "codex"],
      apps: ["t3", "herdr"],
      restart: false,
      skills: refsOf(["acme/skills", "vercel/turborepo@turborepo"]),
      tools: ["node", "go"],
    });
  });

  test("leaves the account T3 Code makes by itself to T3 Code", () => {
    expect(standOf(copy, "accounts/claudeAgent")).toEqual({
      kind: "comes",
      why: "T3 Code makes it by itself, once it finds Claude Code there.",
    });
  });

  test("brings no system, and says so", () => {
    expect(standOf(copy, "system/os")).toEqual({
      kind: "cannot",
      why: "build-2 does not say what it runs. A copy changes no system.",
    });
  });
});

describe("two machines that are the same", () => {
  test("have nothing to copy", () => {
    const copy = setupCopy(edge(), edge({ name: "build-2" }));

    expect(copy.verdict).toBe("same");
    expect(copy.stays).toEqual([]);
    expect(asksOf(copy, false)).toEqual([]);
  });

  test("are not called the same while the first has accounts it does not tell of", () => {
    const from = edge({ copying: { off: [], unlisted: 3 } });
    const copy = setupCopy(from, edge({ name: "build-2" }));

    expect(copy.verdict).toBe("nothing-left");
    expect(copy.groups.find(({ kind }) => kind === "accounts")?.note).toBe(
      "edge-7 has 3 more accounts than it tells the hub of, so those are not here."
    );
  });

  test("are not called the same while the first has an account that is turned off", () => {
    const from = edge({
      copying: { off: ["codex_9", "opencode"], unlisted: 0 },
    });

    const copy = setupCopy(from, edge({ name: "build-2" }));

    expect(copy.verdict).toBe("nothing-left");
    expect(standOf(copy, "accounts/codex_9")).toEqual({
      kind: "cannot",
      why: "It is turned off in T3 Code on edge-7. Turn it on there to copy it.",
    });
    expect(standOf(copy, "accounts/opencode")).toBeUndefined();
  });

  test("are not called the same while the first does not say its accounts or its skills", () => {
    const { accounts, chosen, ...rest } = edge();

    expect(accounts).toHaveLength(3);

    for (const from of [
      { ...rest, chosen },
      edge({ chosen: chosen === null ? null : { ...chosen, skills: null } }),
    ]) {
      expect(setupCopy(from, edge({ name: "build-2" })).verdict).toBe(
        "nothing-left"
      );
    }
  });
});

describe("what the other machine has", () => {
  test("stays, and is named", () => {
    const to = setUp(
      "build-2",
      {
        agents: ["grok"],
        apps: ["t3", "rex"],
        skills: ["acme/skills@review", "other/skills"],
        tools: ["zig"],
      },
      { accounts: [account("codex_7", "Spare", { driver: "codex" })] }
    );

    expect(setupCopy(edge(), to).stays).toEqual([
      "Grok Build",
      "Rex",
      "Zig",
      "1 skill",
      "1 account",
    ]);
  });

  test("is brought again when it was chosen and is not installed", () => {
    const to = setUp(
      "build-2",
      { agents: ["claude"], apps: ["t3", "herdr"], tools: ["go"] },
      { apps: [], installed: { agents: [], tools: [] }, t3: null }
    );

    const copy = setupCopy(edge(), to);

    for (const key of ["agents/claude", "apps/herdr", "tools/go"]) {
      expect(standOf(copy, key)).toMatchObject({
        kind: "gets",
        note: "Chosen there, but not installed",
      });
    }

    expect(standOf(copy, "apps/t3")).toMatchObject({
      kind: "gets",
      note: "Chosen there, but not running",
    });
  });

  test("counts as brought when it is there and was not chosen, so that it stays", () => {
    const to = bare({ installed: { agents: ["claude"], tools: ["go"] } });
    const copy = setupCopy(edge(), to);

    for (const key of ["agents/claude", "tools/go"]) {
      expect(standOf(copy, key)).toMatchObject({
        kind: "gets",
        note: "There already, and stays from now on",
      });
    }
  });

  test("covers a skill by its whole repo, and not the other way round", () => {
    const one = setUp("one", { skills: ["acme/skills@review"] });
    const whole = setUp("whole", { skills: ["acme/skills"] });

    expect(setupCopy(one, whole).verdict).toBe("same");
    expect(pickedKeys(setupCopy(whole, one))).toEqual(["skills/acme/skills"]);
  });

  test("is not called there when a run failed after its skills were chosen", () => {
    const failed = edge({ name: "build-2", runs: [run("copy", "failed")] });
    const copy = setupCopy(edge(), failed);

    expect(copy.verdict).toBe("differs");
    expect(pickedKeys(copy)).toEqual([
      "skills/acme/skills",
      "skills/vercel/turborepo@turborepo",
    ]);

    for (const runs of [[run("copy", "ok")], [run("install", "failed")]]) {
      expect(setupCopy(edge(), edge({ name: "build-2", runs })).verdict).toBe(
        "same"
      );
    }
  });
});

const to = (accounts: NonNullable<Machine["accounts"]>, over = {}) =>
  edge({ name: "build-2", accounts, ...over });

const work = (there: Machine) =>
  standOf(setupCopy(edge(), there), "accounts/claudeAgent_2");

const copyWithout = (...keys: readonly string[]) =>
  setupCopy(edge(), bare(), without(...keys));

describe("an account", () => {
  test("that is there by the same id stays as it is, also by another name", () => {
    expect(work(to([account("claudeAgent_2", "Private")]))).toEqual({
      kind: "has",
      note: "Called Private there",
    });
  });

  test("that is turned off there is there", () => {
    expect(
      work(to([], { copying: { off: ["claudeAgent_2"], unlisted: 0 } }))
    ).toEqual({ kind: "has", note: "Turned off there" });
  });

  test("whose id another agent or another case has there is not brought", () => {
    for (const there of [
      account("claudeAgent_2", "Work", { driver: "codex" }),
      account("ClaudeAgent_2", "Work"),
    ]) {
      expect(work(to([there]))).toEqual({
        kind: "cannot",
        why: `T3 Code on build-2 has another account by its id, ${there.id}, and a copy changes none that is there.`,
      });
    }
  });

  test("may be there already where the other machine has more than it tells", () => {
    expect(work(to([], { copying: { off: [], unlisted: 2 } }))).toMatchObject({
      kind: "gets",
      note: "Stays as it is if it is there already",
    });
  });

  test("goes with the agent and the T3 Code it needs", () => {
    expect(
      standOf(copyWithout("agents/claude"), "accounts/claudeAgent_2")
    ).toEqual({
      kind: "cannot",
      why: "It needs Claude Code, which this copy leaves out.",
    });
    expect(standOf(copyWithout("apps/t3"), "accounts/codex_1")).toEqual({
      kind: "cannot",
      why: "It needs T3 Code, which this copy leaves out.",
    });
    expect(
      standOf(copyWithout("agents/codex"), "accounts/claudeAgent_2")
    ).toMatchObject({ isLeftOut: false, kind: "gets" });
  });

  test("of an agent the first machine never chose needs that agent there first", () => {
    const from = setUp(
      "edge-7",
      { apps: ["t3"] },
      { accounts: [account("claudeAgent_2", "Work")] }
    );

    expect(standOf(setupCopy(from, bare()), "accounts/claudeAgent_2")).toEqual({
      kind: "cannot",
      why: "It needs Claude Code on build-2 first.",
    });
  });

  test("of another agent, or by an id that is no folder, is for T3 Code to add", () => {
    const from = edge({
      accounts: [
        account("cursor_2", "Editor", { driver: "cursor" }),
        account("2nd", "Second"),
      ],
    });

    const copy = setupCopy(from, bare());

    expect(standOf(copy, "accounts/cursor_2")).toEqual({
      kind: "cannot",
      why: "A copy brings accounts of Claude Code and Codex only. Add it in T3 Code on build-2 to have it there.",
    });
    expect(standOf(copy, "accounts/2nd")).toEqual({
      kind: "cannot",
      why: "Its id in T3 Code is not one devbox can use as a folder. Add it in T3 Code on build-2 to have it there.",
    });
  });

  test("whose name lost what looked like a secret goes by its id", () => {
    const from = edge({
      accounts: [account("claudeAgent_2", "key [redacted]")],
    });

    const copy = setupCopy(from, bare());

    expect(standOf(copy, "accounts/claudeAgent_2")).toMatchObject({
      kind: "gets",
      note: "Called claudeAgent_2 there",
    });
  });
});

describe("what a copy cannot bring", () => {
  test("is Rex and Orca on a Mac, which run on Linux", () => {
    const from = setUp("edge-7", { apps: ["rex", "orca", "herdr"] });
    const copy = setupCopy(from, bare({ kind: "mac" }));

    expect(standOf(copy, "apps/rex")).toEqual({
      kind: "cannot",
      why: "devbox sets up Rex on Linux only.",
    });
    expect(pickedKeys(copy)).toEqual(["apps/herdr"]);
  });

  test("is another system, and t3os", () => {
    const os = { id: "ubuntu", name: "Ubuntu", version: "26.04" };
    const from = edge({ os: { ...os, t3os: "0.4.0" } });

    const copy = setupCopy(
      from,
      edge({ name: "build-2", os: { ...os, version: "24.04" } })
    );

    expect(copy.verdict).toBe("nothing-left");
    expect(standOf(copy, "system/os")).toEqual({
      kind: "cannot",
      why: "build-2 runs Ubuntu 24.04. A copy changes no system.",
    });
    expect(standOf(copy, "system/t3os")).toEqual({
      kind: "cannot",
      why: "It has an installer of its own, which erases the whole disk. devbox never installs it.",
    });
    expect(
      standOf(
        setupCopy(
          from,
          edge({ name: "build-2", os: { ...os, t3os: "0.5.0" } })
        ),
        "system/t3os"
      )
    ).toEqual({ kind: "has", note: "0.5.0 there" });
  });
});

describe("restarting T3 Code", () => {
  const withT3 = setUp("build-2", { agents: ["codex"], apps: ["t3"] });

  test("follows an agent that is installed, and Board", () => {
    const from = setUp("edge-7", {
      agents: ["claude", "codex"],
      apps: ["t3", "herdr", "board"],
      tools: ["go"],
    });

    expect(restartsFor(setupCopy(from, withT3), withT3)).toEqual([
      "Claude Code",
      "Board",
    ]);
    expect(
      restartsFor(
        setupCopy(from, withT3, without("agents/claude", "apps/board")),
        withT3
      )
    ).toEqual([]);
  });

  test("is no matter where devbox runs no T3 Code, or the agent is there already", () => {
    const here = bare();

    const has = setUp(
      "build-2",
      { apps: ["t3"] },
      { installed: { agents: ["claude", "codex"], tools: [] } }
    );

    expect(restartsFor(setupCopy(edge(), here), here)).toEqual([]);
    expect(restartsFor(setupCopy(edge(), has), has)).toEqual([]);
  });
});

describe("a machine that takes no copy", () => {
  test("says what stands in the way, first things first", () => {
    const fits = bare();
    const { copying, ...before } = fits;

    expect(copying).toBeDefined();
    expect(cannotTake(fits)).toBeNull();
    expect(cannotTake({ ...fits, role: "member" })).toBe("role");
    expect(cannotTake({ ...fits, state: "offline" })).toBe("offline");
    expect(cannotTake({ ...fits, spoke: null })).toBe("silent");
    expect(cannotTake({ ...fits, spoke: "untrusted" })).toBe("untrusted");
    expect(cannotTake(before)).toBe("old");
    expect(cannotTake(machine("build-2"))).toBe("old");
    expect(cannotTake(machine("build-2", { daemon: { version: "1" } }))).toBe(
      "not-set-up"
    );
    expect(cannotTake({ ...fits, settingUp: true })).toBe("busy");
    expect(cannotTake({ ...fits, runs: [run("update", "running")] })).toBe(
      "busy"
    );
    expect(
      cannotTake({ ...fits, runs: [run("install", "running")] })
    ).toBeNull();
  });
});
