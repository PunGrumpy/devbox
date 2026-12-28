import { describe, expect, test } from "bun:test";

import type { Copying } from "@/lib/copying";
import { accountsLike, followingOf, specLike } from "@/lib/like";
import type { Machine } from "@/lib/machines";
import { DEFAULTS } from "@/lib/recipe";
import type { Spec } from "@/lib/recipe";
import { refsOf } from "@/lib/skills";

import { edge, setUp } from "./support/copying";
import { machine } from "./support/machine";

const LISTS = {
  agents: ["claude", "codex"],
  apps: ["t3", "herdr"],
  skills: refsOf(["acme/skills", "vercel/turborepo@turborepo"]),
  tools: ["node", "go"],
} satisfies Spec;

const COMING = ["accounts/claudeAgent_2", "accounts/codex_1"];

describe("a new machine like one you have", () => {
  test("starts out with what that one chose", () => {
    expect(specLike(edge())).toEqual(LISTS);
  });

  test("starts out with T3 Code too where a devbox from before it was a choice runs it", () => {
    const old = edge({
      chosen: { agents: ["claude"], apps: ["herdr"], skills: null, tools: [] },
    });

    expect(specLike(old)).toEqual({
      agents: ["claude"],
      apps: ["t3", "herdr"],
      skills: [],
      tools: [],
    });
  });

  test("has nothing to start from while the first has not said", () => {
    expect(specLike(machine("edge-7"))).toBeNull();
  });

  test("gets the accounts whose agent and T3 Code it gets", () => {
    expect(accountsLike(edge(), LISTS)).toEqual(COMING);
    expect(accountsLike(edge(), { ...LISTS, agents: ["codex"] })).toEqual([
      "accounts/codex_1",
    ]);
    expect(accountsLike(edge(), { ...LISTS, apps: ["herdr"] })).toEqual([]);
    expect(accountsLike(edge(), DEFAULTS)).toEqual([]);
  });

  test("gets an account of an agent ticked for it that the first never chose itself", () => {
    const from = edge({
      chosen: { agents: ["claude"], apps: ["t3"], skills: [], tools: [] },
    });

    expect(accountsLike(from, LISTS)).toEqual(COMING);
  });
});

const joined = (over: Partial<Machine> = {}) =>
  setUp("build-2", { ...LISTS, skills: ["acme/skills"] }, over);

const following = (to: Machine, copying: Copying | null = null) =>
  followingOf({ from: edge(), keys: COMING, to }, copying);

const keys = new Set(COMING);

describe("the accounts of a machine that has just joined", () => {
  test("wait until it says that T3 Code runs there", () => {
    expect(following(machine("build-2", { spoke: null }))).toBe("waiting");
    expect(following(joined({ settingUp: true }))).toBe("waiting");
    expect(following(joined({ state: "offline" }))).toBe("waiting");
    expect(following(joined({ t3: null }))).toBe("waiting");
  });

  test("are asked for once it takes them, and are there when it says so", () => {
    expect(following(joined())).toBe("ready");
    expect(following(joined(), { keys, hasMore: false, phase: "asking" })).toBe(
      "adding"
    );
    expect(following(joined(), { keys, phase: "done", run: "a-run" })).toBe(
      "adding"
    );
    expect(following(joined({ accounts: edge().accounts }))).toBe("added");
  });

  test("wait for a person where it refused them, stopped, does not trust the hub, or is too old", () => {
    expect(
      following(joined(), { keys, message: "Busy.", phase: "refused" })
    ).toBe("stuck");
    expect(
      following(joined(), {
        keys,
        phase: "stopped",
        run: "a-run",
        waits: false,
        why: "No room.",
      })
    ).toBe("stuck");
    expect(following(joined({ spoke: "untrusted" }))).toBe("stuck");
    expect(following(machine("build-2"))).toBe("stuck");
  });
});
