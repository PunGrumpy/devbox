import { describe, expect, test } from "bun:test";

import { AGENT_STATUSES, fleetAgents, threadKey } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import type { Machine, Rex } from "@/lib/machines";
import {
  groupsOf,
  NO_PLACES,
  placesOf,
  pullRequestText,
  rowLink,
  sinceText,
  stoppedBy,
  titleOf,
  whereOf,
  withHelpers,
  workFound,
} from "@/lib/work";
import type { Work } from "@/lib/work";

import { seeded } from "../../../packages/cli/test/search/search";
import { machine } from "./support/machine";

type Sent<Whole> = Whole extends undefined ? never : Whole;

type Thread = Sent<Machine["t3Work"]>["threads"][number];

const NOW = Date.parse("2026-12-28T09:00:00Z");
const MINUTE = 60 * 1000;

const ago = (minutes: number) => new Date(NOW - minutes * MINUTE).toISOString();

const thread = (id: string, over: Partial<Thread> = {}) =>
  ({
    account: null,
    id,
    model: null,
    parent: null,
    project: "devbox",
    pullRequest: null,
    status: "running",
    title: `Work ${id}`,
    updatedAt: ago(1),
    ...over,
  }) satisfies Thread;

const withThreads = (threads: readonly Thread[], over: Partial<Machine> = {}) =>
  machine("edge-7", {
    t3Work: { counts: {}, more: 0, threads: [...threads], unread: null },
    ...over,
  });

const agentsOf = (threads: readonly Thread[], over: Partial<Machine> = {}) =>
  fleetAgents({ machines: [withThreads(threads, over)] });

const only = (threads: readonly Thread[], over: Partial<Machine> = {}) => {
  const [agent] = agentsOf(threads, over);

  if (agent === undefined) {
    throw new Error("the machine has no agent");
  }

  return agent;
};

const said = (work: readonly Work[]) =>
  work.map(({ agent, helpers, status }) =>
    [
      `${agent.session.id} ${status}`,
      ...helpers.map(({ session }) => session.id),
    ].join(" < ")
  );

const SEEDS = Array.from({ length: 300 }, (_, seed) => seed);

const STATUSES = ["waiting", "running", "failed", "idle", "unknown"] as const;

const threadsIn = (random: ReturnType<typeof seeded>) => {
  const ids = Array.from({ length: random.int(12) + 1 }, (_, at) => `t${at}`);

  return ids.map((id) =>
    thread(id, {
      parent: random.pick([null, ...ids, "gone"]),
      status: random.pick(STATUSES),
      updatedAt: ago(random.int(400)),
    })
  );
};

const parentOf = (agents: readonly FleetAgent[], { thread: own }: FleetAgent) =>
  agents.find(({ session }) => session.id === own?.parent);

const above = (agents: readonly FleetAgent[], agent: FleetAgent) => {
  const seen = new Set<FleetAgent>();
  let next = parentOf(agents, agent);

  while (next !== undefined && !seen.has(next)) {
    seen.add(next);
    next = parentOf(agents, next);
  }

  return seen;
};

describe("a piece of work and its helpers", () => {
  test("folds the helpers of a thread into it, and theirs with them", () => {
    const work = withHelpers(
      agentsOf([
        thread("lead"),
        thread("one", { parent: "lead" }),
        thread("two", { parent: "one", status: "idle" }),
        thread("alone", { parent: "gone" }),
      ])
    );

    expect(said(work)).toEqual(["lead working < one < two", "alone working"]);
  });

  test("goes on while a helper works, though the one that started it rests", () => {
    const work = withHelpers(
      agentsOf([
        thread("lead", { status: "idle" }),
        thread("one", { parent: "lead" }),
      ])
    );

    expect(said(work)).toEqual(["lead working < one"]);
  });

  test("never folds a thread into one of the same id on another machine", () => {
    const agents = fleetAgents({
      machines: [
        withThreads([thread("lead")]),
        { ...withThreads([thread("one", { parent: "lead" })]), name: "edge-9" },
      ],
    });

    expect(said(withHelpers(agents))).toEqual(["lead working", "one working"]);
  });

  test.each(SEEDS)(
    "in fleet %i holds each agent once, hides none that asks for a person, and folds the rest",
    (seed) => {
      const agents = agentsOf(threadsIn(seeded(seed)));
      const work = withHelpers(agents);

      const held = work.flatMap(({ agent, helpers }) => [agent, ...helpers]);

      expect(held).toHaveLength(agents.length);
      expect(new Set(held)).toEqual(new Set(agents));

      for (const { agent, helpers, status } of work) {
        const ranks = [agent, ...helpers].map((each) =>
          AGENT_STATUSES.indexOf(each.status)
        );

        expect(AGENT_STATUSES.indexOf(status)).toBe(Math.min(...ranks));

        const isAsking =
          agent.status === "blocked" || agent.status === "failed";

        const starters = above(agents, agent);

        expect(isAsking || starters.size === 0 || starters.has(agent)).toBe(
          true
        );

        for (const helper of helpers) {
          expect(["blocked", "failed"]).not.toContain(helper.status);
          expect(above(agents, helper).has(agent)).toBe(true);
        }
      }
    }
  );
});

const orderOf = (agents: readonly FleetAgent[], places = NO_PLACES) => {
  const next = placesOf(agents, places);

  return {
    order: groupsOf(withHelpers(agents), next).map(({ status, work }) =>
      [status, ...said(work)].join(": ")
    ),
    places: next,
  };
};

describe("the groups of the work", () => {
  test("come waiting, failed, working, done, idle and unknown, without the empty ones, and the newest first in each", () => {
    const rex = {
      dnsName: null,
      sessions: [
        {
          id: "s1",
          label: null,
          programs: [{ app: "codex", name: "codex", status: "done" as const }],
        },
      ],
      startedAt: ago(60),
      version: "0.1.0",
    } satisfies Rex;

    const agents = agentsOf(
      [
        thread("u", { status: "unknown" }),
        thread("i1", { status: "idle", updatedAt: ago(90) }),
        thread("i2", { status: "idle", updatedAt: ago(30) }),
        thread("w", { status: "waiting" }),
        thread("f", { status: "failed" }),
      ],
      { rex }
    );

    expect(orderOf(agents).order).toEqual([
      "blocked: w blocked",
      "failed: f failed",
      "done: s1 done",
      "idle: i2 idle: i1 idle",
      "unknown: u unknown",
    ]);
  });

  test.each(SEEDS)(
    "in fleet %i stay in order when a poll changes only when agents last changed",
    (seed) => {
      const random = seeded(seed);
      const threads = threadsIn(random);
      const first = orderOf(agentsOf(threads));

      const later = agentsOf(
        threads.map((each) => ({ ...each, updatedAt: ago(-random.int(400)) }))
      );

      const second = orderOf(later, first.places);

      expect(second.order).toEqual(first.order);
      expect(second.places).toBe(first.places);
    }
  );

  test("put a thread first when it comes to a new status, and leave the others as they were", () => {
    const threads = [
      thread("a", { status: "idle", updatedAt: ago(50) }),
      thread("b", { status: "idle", updatedAt: ago(40) }),
      thread("c", { updatedAt: ago(30) }),
    ];

    const first = orderOf(agentsOf(threads));

    const second = orderOf(
      agentsOf(
        threads.map((each) =>
          each.id === "c"
            ? { ...each, status: "idle", updatedAt: ago(0) }
            : { ...each, updatedAt: ago(each.id === "a" ? 1 : 2) }
        )
      ),
      first.places
    );

    expect(first.order).toEqual(["working: c working", "idle: b idle: a idle"]);
    expect(second.order).toEqual(["idle: c idle: b idle: a idle"]);
  });
});

const CLAUDE = {
  checkedAt: ago(3),
  driver: "claudeAgent",
  id: "claudeAgent_1",
  limits: [],
  name: "Work",
  plan: null,
  signedIn: true,
} satisfies Sent<Machine["accounts"]>[number];

const session = (label: string | null) =>
  machine("edge-7", {
    rex: {
      dnsName: null,
      sessions: [
        {
          label,
          id: "s1",
          programs: [{ app: "codex", name: "codex", status: "idle" }],
        },
      ],
      startedAt: ago(60),
      version: "0.1.0",
    },
  });

describe("what a row says", () => {
  test("is the title over its project and machine, and says a Rex terminal is one", () => {
    const places = [
      ...agentsOf([thread("t", { title: "Ship it" })]),
      ...agentsOf([thread("t", { project: null, title: " " })]),
      ...fleetAgents({ machines: [session("api"), session(null)] }),
    ].map((agent) => `${titleOf(agent)}, ${whereOf(agent)}`);

    expect(places).toEqual([
      "Ship it, devbox in T3 Code on edge-7",
      "An agent in T3 Code, T3 Code on edge-7",
      "api, Codex in Rex on edge-7",
      "Codex, Rex on edge-7",
    ]);
  });

  test("has the pull request's number and state, and no state it does not know", () => {
    const requests = (["open", "merged", "unknown"] as const).map((state) =>
      pullRequestText(
        only([thread("t", { pullRequest: { number: 214, state } })])
      )
    );

    expect(requests).toEqual(["#214 open", "#214 merged", "#214"]);
    expect(pullRequestText(only([thread("t")]))).toBeNull();
  });

  test("counts from now on, and never backwards", () => {
    expect(
      [-5 * MINUTE, 0, 59_000, MINUTE, 60 * MINUTE].map((past) =>
        sinceText(NOW - past, NOW)
      )
    ).toEqual(["now", "now", "now", "1m", "1h"]);
  });

  test("leads to the thread in T3 Code, and to the machine where nothing opens it", () => {
    const t3 = {
      environmentId: "env-7",
      label: "edge-7",
      latencyMs: 9,
      link: null,
      url: null,
      version: "1.0.0",
    };

    expect(rowLink(only([thread("t")], { t3 }))).toEqual({
      href: "https://app.t3.codes/threads/env-7/t",
      isAway: true,
    });
    expect(rowLink(only([thread("t")]))).toEqual({
      href: "#/machines/edge-7",
      isAway: false,
    });
  });

  test("says the account is why only for one that failed on it", () => {
    const why = (status: Thread["status"], signedIn: boolean) =>
      stoppedBy(
        only([thread("t", { account: "claudeAgent_1", status })], {
          accounts: [{ ...CLAUDE, signedIn }],
        }),
        NOW
      );

    expect(why("failed", false)).toBe("Its account is signed out");
    expect(why("failed", true)).toBeNull();
    expect(why("waiting", false)).toBeNull();
    expect(
      stoppedBy(only([thread("t", { status: "failed" })]), NOW)
    ).toBeNull();
  });
});

describe("a search of the work", () => {
  const agents = agentsOf(
    [
      thread("lead", { title: "Move the queue" }),
      thread("one", {
        account: "claudeAgent_1",
        parent: "lead",
        project: "shop",
        pullRequest: { number: 214, state: "open" },
        title: "Write the way back",
      }),
    ],
    { accounts: [CLAUDE] }
  );

  test.each([
    ["its title", " WAY back "],
    ["its project", "shop"],
    ["its account", "work"],
    ["its pull request", "#214"],
    ["its agent", "claude"],
  ])("finds a helper by %s, as a row of its own", (_, query) => {
    expect(said(workFound(agents, query))).toEqual(["one working"]);
  });

  test("finds by the machine, finds all for no words, and nothing for others", () => {
    expect(said(workFound(agents, "edge-7"))).toEqual([
      "lead working",
      "one working",
    ]);
    expect(said(workFound(agents, "  "))).toEqual(["lead working < one"]);
    expect(workFound(agents, "grok")).toEqual([]);
  });
});

test("a thread's key is the one its helpers name it by", () => {
  expect(only([thread("t")]).key).toBe(threadKey("edge-7", "t"));
});
