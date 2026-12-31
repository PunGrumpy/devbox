import { describe, expect, test } from "bun:test";

import type { AgentToken } from "@/lib/agent-tokens";
import type { CopyAsk } from "@/lib/copy-ask";
import { keyOfTick, oneCopy } from "@/lib/copy-one";
import type { OneTick } from "@/lib/copy-one";
import { asksOf, pickedKeys } from "@/lib/copy-setup";
import type { Copying } from "@/lib/copying";
import type { Machine } from "@/lib/machines";
import { ENTRY_IDS } from "@/lib/market-ids";
import type { EntryId } from "@/lib/market-ids";
import {
  canAdd,
  canRemove,
  cardMark,
  firstShown,
  installStand,
  onMachine,
  standingOf,
  standingsOf,
  standingText,
  tickOf,
} from "@/lib/market-standing";
import type { Known } from "@/lib/market-standing";

import { account, setUp } from "./support/copying";
import { allowing, machine } from "./support/machine";
import { backedUp, bare } from "./support/memory-hub";
import { brokenPlace, placeOf } from "./support/places";

const TICKS = ENTRY_IDS.flatMap((id) => {
  const tick = tickOf(id);

  return tick === null ? [] : [[id, tick] as const];
});

const known = (
  machines: readonly Machine[],
  over: Partial<Omit<Known, "snapshot">> = {}
) =>
  ({
    looks: [],
    places: [],
    settings: null,
    snapshot: { cloudflare: null, machines: [...machines] },
    tokens: [],
    ...over,
  }) satisfies Known;

const token = (over: Partial<AgentToken> = {}) =>
  ({
    deploys: [],
    ended: false,
    endsAt: null,
    id: "3",
    machines: "all",
    madeAt: null,
    madeBy: null,
    name: "Codex on edge-7",
    usedAt: null,
    ...over,
  }) satisfies AgentToken;

const listsOf = ({ id, kind }: OneTick) => ({ [kind]: [id] });

const RUNNING = {
  endedAt: null,
  id: "20261202-101500-0a1b",
  startedAt: "2026-12-02T10:15:00Z",
  status: "running",
  tail: [],
  what: "update",
};

const { copying: _copying, ...old } = setUp("old-1");

const MACHINES: readonly (readonly [string, Machine])[] = [
  ["with nothing", setUp("new-1")],
  [
    "with a set of its own",
    setUp("edge-7", { agents: ["claude"], apps: ["t3"], tools: ["node"] }),
  ],
  ["that is a Mac", setUp("mac-1", {}, { kind: "mac" })],
  ["that is offline", setUp("away-1", {}, { state: "offline" })],
  ["that does not trust the hub", setUp("new-2", {}, { spoke: "untrusted" })],
  ["that sets itself up", setUp("busy-1", {}, { runs: [RUNNING] })],
  ["that says nothing", machine("quiet-1", { spoke: null })],
  ["with an older devbox", old],
];

const idsIn = ({ accounts, agents, apps, skills, tools }: CopyAsk) => {
  const ids: readonly string[] = [...agents, ...apps, ...skills, ...tools];

  return [...accounts.map(({ id }) => id), ...ids];
};

describe.each(TICKS)("%s", (id, tick) => {
  test.each(MACHINES)(
    "is asked for alone, and offered on a machine %s only where it comes",
    (_, target) => {
      const copy = oneCopy(tick, target);
      const stand = installStand(tick, target, null);
      const brought = pickedKeys(copy);

      expect(stand.note).not.toBe("");
      expect(stand.kind === "open" ? brought : [keyOfTick(tick)]).toEqual([
        keyOfTick(tick),
      ]);
      expect(asksOf(copy, false).map(idsIn)).toEqual(brought.map(() => [id]));
    }
  );

  test("is there once its machine has it, and comes off again", () => {
    const has = setUp("edge-7", listsOf(tick));

    expect(onMachine(tick, has).kind).toBe("has");
    expect(installStand(tick, has, null)).toEqual({
      kind: "has",
      note: "Has it already",
    });
    expect(canRemove(tick, has)).toBe(true);
    expect(standingOf(id, known([has, setUp("new-1")]))).toMatchObject({
      isEverywhere: false,
      isIn: true,
      needs: [],
      on: ["edge-7"],
    });
    expect(standingOf(id, known([has])).isEverywhere).toBe(true);
  });

  test("comes off no machine that lacks it, is away, or is not the person's to change", () => {
    const lists = listsOf(tick);

    for (const each of [
      setUp("edge-7"),
      setUp("edge-7", lists, { state: "offline" }),
      setUp("edge-7", lists, { spoke: "untrusted" }),
      setUp("edge-7", lists, { runs: [RUNNING] }),
      setUp("edge-7", lists, { role: "member" }),
      setUp("edge-7", lists, { role: "viewer" }),
    ]) {
      expect(canRemove(tick, each)).toBe(false);
    }
  });
});

const CLAUDE = { id: "claude", kind: "agents" } as const;
const BOARD = { id: "board", kind: "apps" } as const;

describe("something wrong with an entry", () => {
  test("is an account that is signed out, by its name and its machine", () => {
    const out = setUp(
      "edge-7",
      { agents: ["claude"] },
      { accounts: [account("claudeAgent_2", "Work", { signedIn: false })] }
    );

    expect(onMachine(CLAUDE, out).kind).toBe("signed-out");
    expect(standingOf("claude", known([out]))).toMatchObject({
      isIn: true,
      needs: [{ kind: "sign-in", said: "Work is signed out on edge-7." }],
      on: [],
    });
  });

  test("is an app that stopped, and one that was chosen and is not there", () => {
    const stopped = setUp(
      "edge-7",
      { apps: ["board"] },
      { apps: [{ id: "board", running: false, version: null }] }
    );

    const missing = setUp("edge-8", { apps: ["board"] }, { apps: [] });

    expect(onMachine(BOARD, stopped).kind).toBe("stopped");
    expect(onMachine(BOARD, missing).kind).toBe("missing");
    expect(
      standingOf("board", known([stopped, missing])).needs.map(
        ({ said }) => said
      )
    ).toEqual([
      "It does not run on edge-7.",
      "edge-8 chose it, and does not have it.",
    ]);
  });

  test("is on its way, and not wrong, while its machine sets itself up", () => {
    const coming = setUp(
      "edge-8",
      { apps: ["board"] },
      { apps: [], runs: [RUNNING] }
    );

    expect(onMachine(BOARD, coming).kind).toBe("coming");
    expect(standingOf("board", known([coming]))).toMatchObject({
      isIn: true,
      needs: [],
    });
  });

  test("is a backup that failed, a place that takes no notice, and a token that ended", () => {
    const failed = backedUp(
      "edge-7",
      {},
      { backup: { at: "2026-12-02T03:00:00Z", last: "failed", workedAt: null } }
    );

    expect(
      standingOf("r2", known([failed])).needs.map(({ kind }) => kind)
    ).toEqual(["backup"]);
    expect(
      standingOf(
        "slack",
        known([], {
          places: [brokenPlace("1", "Slack said no. Make a new one.")],
        })
      ).needs.map(({ said }) => said)
    ).toEqual(["Team chat: Slack said no."]);
    expect(
      standingOf(
        "mcp",
        known([], {
          tokens: [token(), token({ ended: true, id: "4", name: "Reader" })],
        })
      )
    ).toMatchObject({
      isIn: true,
      needs: [{ said: "The token of Reader ended, and opens nothing." }],
      said: "1 agent has a token",
    });
  });
});

test("a run about something else says nothing of an entry", () => {
  const copying = {
    hasMore: false,
    keys: new Set(["agents/codex"]),
    line: null,
    phase: "going",
    run: RUNNING.id,
    trouble: null,
  } satisfies Copying;

  expect(installStand(CLAUDE, setUp("edge-7"), copying)).toMatchObject({
    kind: "cannot",
    note: "It is setting itself up now. It can take this once that is done.",
  });
  expect(
    installStand({ id: "codex", kind: "agents" }, setUp("edge-7"), copying).kind
  ).toBe("going");
});

const EVERYTHING = {
  agents: ["claude", "codex"],
  apps: ["t3", "agent-browser"],
} as const;

const FLEETS: readonly (readonly [string, Known])[] = [
  ["no machine", known([])],
  ["one bare machine", known([setUp("edge-7")])],
  [
    "two that differ",
    known([
      setUp("edge-7", { agents: ["claude"] }),
      setUp("edge-8", { agents: ["claude", "codex"] }),
    ]),
  ],
  [
    "one with nearly all of it",
    known(
      [
        setUp("edge-7", {
          agents: [...EVERYTHING.agents],
          apps: [...EVERYTHING.apps],
        }),
      ],
      { places: [placeOf("1")], tokens: [token()] }
    ),
  ],
  [
    "a hub that has yet to answer",
    known([setUp("edge-7")], { places: null, tokens: null }),
  ],
  ["one that is backed up", known([backedUp("edge-7"), bare("edge-8")])],
  ["machines that take a database", known([allowing("edge-7", "database")])],
  [
    "machines that are away",
    known([setUp("edge-7", {}, { state: "offline" })]),
  ],
];

describe("the two large pictures", () => {
  test.each(FLEETS)("are, with %s, of what can be added now", (_, fleet) => {
    const standings = standingsOf(fleet);

    for (const isWaiting of [false, true]) {
      const shown = firstShown(fleet, standings, isWaiting);
      const ids = shown.filter((id) => id !== null);

      expect(shown.length).toBeLessThanOrEqual(2);
      expect(new Set(ids).size).toBe(ids.length);
      expect(shown).toEqual([...ids, ...shown.slice(ids.length)]);
      expect(isWaiting || ids.length === shown.length).toBe(true);

      for (const id of ids) {
        expect(standings.get(id)?.isEverywhere).toBe(false);
        expect(canAdd(id, fleet.snapshot.machines)).toBe(true);
      }
    }
  });

  test("wait where the hub has yet to say whether one is added, so that none is taken back", () => {
    const asked = known([setUp("edge-7")], { places: null, tokens: null });

    expect(firstShown(asked, standingsOf(asked), true)).toEqual([null, null]);
    expect(firstShown(asked, standingsOf(asked), false)).toEqual([
      "slack",
      "cloudflare",
    ]);
  });

  test("wait for the hub's settings too, which can hold a webhook of their own", () => {
    const asked = known([setUp("edge-7")]);

    expect(firstShown(asked, standingsOf(asked), true)).toEqual([null, null]);
  });

  test("lead with what nobody added, before what some machine lacks", () => {
    const fleet = known(
      [setUp("edge-7", { agents: ["claude"] }), setUp("edge-8")],
      { places: [placeOf("1")] }
    );

    expect(firstShown(fleet, standingsOf(fleet), false)).toEqual([
      "cloudflare",
      "mcp",
    ]);
  });
});

const markIn = (id: EntryId, fleet: Known) =>
  cardMark(standingOf(id, fleet), fleet.snapshot.machines.length);

describe("what a card and a page say", () => {
  const claude = { agents: ["claude" as const] };

  test("is where an entry is, and nothing for one that nobody added", () => {
    const one = known([
      setUp("edge-7", claude),
      setUp("edge-8"),
      setUp("edge-9"),
    ]);

    const two = known([
      setUp("edge-7", claude),
      setUp("edge-8", claude),
      setUp("edge-9"),
    ]);

    const all = known([setUp("edge-7", claude), setUp("edge-8", claude)]);

    const alone = known([setUp("edge-7", claude)]);

    expect(markIn("codex", one)).toBeNull();
    expect(markIn("claude", alone)?.text).toBe("edge-7");
    expect(standingText(standingOf("codex", one))).toBeNull();
    expect(markIn("claude", one)?.text).toBe("edge-7");
    expect(markIn("claude", two)?.text).toBe("2 machines");
    expect(markIn("claude", all)?.text).toBe("Every machine");
    expect(standingText(standingOf("claude", two))).toBe(
      "On edge-7 and edge-8."
    );
    expect(markIn("slack", known([], { places: [placeOf("1")] }))?.text).toBe(
      "Connected"
    );
  });

  test("names a machine in the page's words also when its account is signed out", () => {
    const out = setUp("edge-7", claude, {
      accounts: [account("claudeAgent", "Claude", { signedIn: false })],
    });

    const fleet = known([setUp("edge-8", claude), out]);

    expect(markIn("claude", fleet)).toEqual({ isWell: false, text: "Sign in" });
    expect(standingText(standingOf("claude", fleet))).toBe(
      "On edge-7 and edge-8."
    );
  });
});
