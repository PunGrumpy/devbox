import { describe, expect, test } from "bun:test";

import { fleetAccounts } from "@/lib/accounts";
import {
  AGENT_STATUSES,
  fleetAgents,
  needCount,
  needsYou,
  threadKey,
} from "@/lib/agents";
import type { AgentStatus } from "@/lib/agents";
import {
  allWork,
  keptAfter,
  NOTHING_KEPT,
  pieceSaid,
  piecesIn,
  roomiest,
  signsInFirst,
  stationOf,
  workIn,
} from "@/lib/factory";
import type { Kept, WorkFilter } from "@/lib/factory";
import type { Account, Machine } from "@/lib/machines";
import { STATIONS } from "@/lib/stations";
import { titleOf } from "@/lib/work";

import { seeded } from "../../../packages/cli/test/search/search";
import { atWork, fleetAtWork, other, READ_AT, thread } from "./support/work";
import type { Thread } from "./support/work";

const NOW = Date.parse(READ_AT);
const SEEDS = Array.from({ length: 250 }, (_, seed) => seed);

const TASKS = [
  {
    machine: "edge-1",
    task: {
      channel: "shop",
      claimedBy: null,
      id: "task-1",
      state: "open",
      text: "Write down how a refund is made",
    },
  },
] as const;

const NO_FILTER = { at: null, machine: null, status: null } as const;

const workOf = (machines: readonly Machine[], kept: Kept = NOTHING_KEPT) => {
  const agents = fleetAgents({ machines });
  const next = keptAfter(kept, agents);

  return { agents, kept: next, lines: allWork(agents, TASKS, next) };
};

const keysIn = (
  { kept, lines }: ReturnType<typeof workOf>,
  filter: Partial<WorkFilter>,
  query = ""
) =>
  piecesIn(workIn(lines, { ...NO_FILTER, ...filter }, query, kept))
    .map(({ key }) => key)
    .toSorted();

describe("the work on the Factory page", () => {
  test("is every agent there is and every task on a Board, each of them once", () => {
    for (const seed of SEEDS) {
      const { agents, lines } = workOf(fleetAtWork(seeded(seed)));
      const keys = piecesIn(lines).map(({ key }) => key);

      expect({ seed, keys: keys.toSorted() }).toEqual({
        seed,
        keys: [
          ...agents.map(({ key }) => key),
          ["edge-1", "task", "task-1"].join("\n"),
        ].toSorted(),
      });
    }
  });

  test("an address of the old Agents page shows the agents of its status and its machine, and no other", () => {
    for (const seed of SEEDS) {
      const machines = fleetAtWork(seeded(seed));
      const work = workOf(machines);

      for (const status of AGENT_STATUSES) {
        for (const machine of [null, ...machines.map(({ name }) => name)]) {
          const wanted = work.agents.filter(
            (agent) =>
              agent.status === status &&
              (machine === null || agent.machine === machine)
          );

          expect({
            machine,
            seed,
            status,
            keys: keysIn(work, { machine, status }),
          }).toEqual({
            machine,
            seed,
            status,
            keys: wanted.map(({ key }) => key).toSorted(),
          });
        }
      }
    }
  });

  test("every piece stands at one station, so the four addresses hold all of it between them", () => {
    for (const seed of SEEDS) {
      const work = workOf(fleetAtWork(seeded(seed)));

      expect(STATIONS.flatMap((at) => keysIn(work, { at })).toSorted()).toEqual(
        keysIn(work, {})
      );
    }
  });

  test("starts with what needs a person, in the order of the card", () => {
    for (const seed of SEEDS) {
      const { kept, lines } = workOf(fleetAtWork(seeded(seed)));

      expect(
        lines.slice(0, kept.queue.length).map(({ piece }) => piece.key)
      ).toEqual([...kept.queue]);
    }
  });

  test("a search finds a task by its words, its channel, its machine and the Board", () => {
    const work = workOf([atWork("edge-1", [thread("1")])]);
    const task = ["edge-1", "task", "task-1"].join("\n");

    expect(
      ["refund", "SHOP", "board", "nothing"].map((query) =>
        keysIn(work, {}, query)
      )
    ).toEqual([[task], [task], [task], []]);
    expect(keysIn(work, {}, "edge-1")).toHaveLength(2);
  });
});

type State = NonNullable<Thread["pullRequest"]>["state"];

const at = (status: AgentStatus, state: State | null) => {
  const pullRequest = state === null ? null : { state, number: 7 };
  const machines = [atWork("edge-1", [thread("1", { pullRequest })])];

  return fleetAgents({ machines }).map((agent) => stationOf(agent, status));
};

describe("where a thread's work stands", () => {
  test("is its pull request only while the agent rests", () => {
    expect(at("idle", "open")).toEqual(["pull-request"]);
    expect(at("idle", "draft")).toEqual(["pull-request"]);
    expect(at("idle", "merged")).toEqual(["merged"]);
    expect(at("idle", "closed")).toEqual(["agent"]);
    expect(at("idle", null)).toEqual(["agent"]);
  });

  test("is with the agent again once it works, waits or failed", () => {
    expect(
      (["working", "blocked", "failed"] as const).flatMap((status) => [
        ...at(status, "open"),
        ...at(status, "merged"),
      ])
    ).toEqual(Array.from({ length: 6 }, () => "agent"));
  });
});

describe("the agents that need a person", () => {
  test("are as many as the sidebar counts", () => {
    for (const seed of SEEDS) {
      const machines = fleetAtWork(seeded(seed));

      expect(workOf(machines).kept.queue).toHaveLength(needCount({ machines }));
    }
  });

  test("are those that wait before those that failed, and the one that stood longest first", () => {
    const { agents, kept } = workOf([
      atWork(
        "edge-1",
        [
          thread("late", {
            status: "waiting",
            updatedAt: "2026-12-02T09:50:00Z",
          }),
          thread("broken", {
            status: "failed",
            updatedAt: "2026-12-01T09:00:00Z",
          }),
          thread("early", {
            status: "waiting",
            updatedAt: "2026-12-02T07:00:00Z",
          }),
          thread("busy"),
        ],
        [other("timeless", { status: "waiting", updatedAt: null })]
      ),
    ]);

    const titles = new Map(agents.map((each) => [each.key, titleOf(each)]));

    expect(kept.queue.map((key) => titles.get(key))).toEqual([
      "Work early",
      "Work late",
      "Work timeless",
      "Work broken",
    ]);
    expect(kept.hand).toBe(threadKey("edge-1", "early"));
  });

  test("keep the one in hand and their order from report to report, whatever else changes", () => {
    let moved = 0;

    for (const seed of SEEDS) {
      const random = seeded(seed);
      let { kept } = workOf(fleetAtWork(random));

      for (let step = 0; step < 6; step += 1) {
        const before = kept;
        const machines = fleetAtWork(random);
        const needing = fleetAgents({ machines }).filter(needsYou);
        const keys = new Set(needing.map(({ key }) => key));

        ({ kept } = workOf(machines, before));

        const stayed = before.queue.filter((key) => keys.has(key));
        const isHeld = before.hand !== null && keys.has(before.hand);

        moved += Number(!isHeld && kept.hand !== null);

        expect({
          seed,
          step,
          first: kept.queue.slice(0, stayed.length),
          hand: isHeld ? kept.hand : before.hand,
          isInQueue: kept.hand === null || kept.queue.includes(kept.hand),
          isNone: kept.hand === null,
        }).toEqual({
          seed,
          step,
          first: stayed,
          hand: before.hand,
          isInQueue: true,
          isNone: keys.size === 0,
        });
      }
    }

    expect(moved).toBeGreaterThan(100);
  });

  test("bring up the next one when the one in hand is settled, not the first again", () => {
    const three = ["a", "b", "c"].map((id, index) =>
      thread(id, {
        status: "waiting",
        updatedAt: `2026-12-02T0${index + 1}:00:00Z`,
      })
    );

    const { kept } = workOf([atWork("edge-1", three)]);
    const inHand = { ...kept, hand: threadKey("edge-1", "b") };

    const settled = (id: string) =>
      workOf(
        [
          atWork(
            "edge-1",
            three.map((each) =>
              each.id === id ? { ...each, status: "running" } : each
            )
          ),
        ],
        inHand
      ).kept.hand;

    expect(settled("b")).toBe(threadKey("edge-1", "c"));
    expect(settled("a")).toBe(threadKey("edge-1", "b"));
  });

  test("give back what was kept when a report says the same again", () => {
    const machines = fleetAtWork(seeded(3));
    const { kept } = workOf(machines);

    expect(keptAfter(kept, fleetAgents({ machines }))).toBe(kept);
  });
});

const account = (id: string, usedPercent: number, signedIn = true) =>
  ({
    id,
    signedIn,
    checkedAt: READ_AT,
    driver: "claudeAgent",
    home: "account",
    limits: [
      { usedPercent, label: "Weekly", resetsAt: "2026-12-04T10:00:00Z" },
    ],
    name: `Account ${id}`,
    plan: null,
  }) satisfies Account;

const failedOn = (id: string, signsIn: boolean) => {
  const machine = atWork(
    "edge-1",
    [thread("1", { account: id, status: "failed" })],
    [],
    {
      accounts: [
        account("full", 100),
        account("half", 50),
        account("fresh", 5),
        account("out", 0, false),
      ],
      copying: { signsIn, off: [], unlisted: 0 },
    }
  );

  const [agent] = fleetAgents({ machines: [machine] });

  if (agent === undefined) {
    throw new Error("The thread is not an agent.");
  }

  return { agent, machine };
};

const asked = (id: string, signsIn: boolean) => {
  const { agent, machine } = failedOn(id, signsIn);

  return signsInFirst(agent, machine)?.id ?? null;
};

describe("an agent that failed on its account", () => {
  test("is told of the account with the most room, never of one that is signed out", () => {
    const { machine } = failedOn("full", true);

    expect(
      roomiest(
        fleetAccounts([machine], NOW),
        machine.name,
        account("full", 100)
      )?.account.id
    ).toBe("fresh");
  });

  test("is signed in from the card only when its account is signed out and the machine can do that", () => {
    expect(asked("out", true)).toBe("out");
    expect(asked("out", false)).toBeNull();
    expect(asked("full", true)).toBeNull();
  });
});

test("a piece on the floor says its title, its state and its place", () => {
  const { lines } = workOf([
    atWork("edge-1", [
      thread("1", {
        pullRequest: { number: 7, state: "open" },
        status: "idle",
      }),
    ]),
  ]);

  expect(piecesIn(lines).map(pieceSaid)).toEqual([
    "Work 1, Pull request, An agent in T3 Code, devbox in T3 Code on edge-1, pull request #7 open",
    "Write down how a refund is made, Nobody has it, on the Board of edge-1",
  ]);
});
