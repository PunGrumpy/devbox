import type { FakeMachine } from "./fake-hub";
import { NO_AGENTS } from "./other-agents";
import type { FakeAgents } from "./other-agents";
import { manyAccounts, oneAccount } from "./t3-work";
import type { FakeWork } from "./t3-work";

type Thread = FakeWork["threads"][number];

type Agent = FakeAgents["agents"][number];

const MINUTE = 60 * 1000;

const TITLES = [
  "Show every order on one page",
  "Name the log fields",
  "Cache the product list",
  "Choose how money is rounded",
  "Test the refund",
  "Pin the base image",
  "Sort the open issues",
  "Write the way back",
  "Raise the upload limit",
];

const LONG_TITLE =
  "Move the billing reconciliation to PostgreSQL 18, no downtime";

const LONG_NAME =
  "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-01.corp";

const PROJECTS = ["shop", "api", "infra", "site", "search"];

const STATUSES = [
  "running",
  "running",
  "idle",
  "waiting",
  "idle",
  "running",
  "idle",
  "idle",
  "failed",
  "idle",
  "unknown",
] as const satisfies readonly Thread["status"][];

const REQUESTS = ["merged", "open", "open", "draft"];

const APPS = ["herdr", "terminal", "tmux", "rex", "orca"];

const nth = <Item>(items: readonly Item[], at: number) =>
  items[at % items.length];

const shared = (at: number) => ({
  id: `made-${at}`,
  project: nth(PROJECTS, at) ?? null,
  status: nth(STATUSES, at) ?? "idle",
  title: at % 13 === 5 ? LONG_TITLE : (nth(TITLES, at) ?? null),
  updatedAt: new Date(Date.now() - at * 7 * MINUTE).toISOString(),
});

const threadAt = (at: number) => {
  const own = shared(at);

  return {
    ...own,
    account: at % 4 === 0 ? "codex_1" : "claudeAgent_1",
    model: "claude-opus-5-6",
    parent: null,
    pullRequest:
      own.status === "idle"
        ? { number: 100 + at, state: nth(REQUESTS, at) ?? "open" }
        : null,
    title: own.title ?? "New thread",
  } satisfies Thread;
};

const agentAt = (at: number) =>
  ({
    ...shared(at),
    account: null,
    agent: at % 3 === 0 ? "codex" : "claude",
    app: nth(APPS, at) ?? null,
    place: "Checkout",
  }) satisfies Agent;

const from0 = (count: number) => Array.from({ length: count }, (_, at) => at);

const plain = ({ doctor: _doctor, ...from }: FakeMachine, name: string) =>
  ({
    ...from,
    backup: null,
    here: false,
    otherAgents: NO_AGENTS,
    rex: null,
    runs: [],
    t3:
      from.t3 === null
        ? null
        : { ...from.t3, label: name, url: `https://${name}.tail1234.ts.net` },
    t3Work: { counts: {}, threads: [] },
    units: [],
    accounts: oneAccount(Date.now()),
    name,
  }) satisfies FakeMachine;

const BUSY = 12;
const THREADS_EACH = 5;
const AGENTS_EACH = 1;

const busyAt = (from: FakeMachine, at: number) => {
  const name = at === 4 ? LONG_NAME : `edge-${at + 1}`;
  const machine = plain(from, name);

  if (at === BUSY - 1) {
    return {
      ...machine,
      lastHeard: new Date(Date.now() - 190 * MINUTE).toISOString(),
      state: "offline",
      tailscale: null,
    } satisfies FakeMachine;
  }

  if (at === BUSY - 2) {
    const { otherAgents: _agents, t3Work: _work, ...older } = machine;

    return older satisfies FakeMachine;
  }

  return {
    ...machine,
    accounts: manyAccounts(Date.now()).slice(at % 4, (at % 4) + 3),
    otherAgents: {
      agents: from0(AGENTS_EACH).map((each) => agentAt(at * 11 + each)),
      counts: {},
    },
    t3Work: {
      counts: {},
      threads: from0(THREADS_EACH).map((each) =>
        threadAt(at * THREADS_EACH + each)
      ),
    },
  } satisfies FakeMachine;
};

/** Twelve machines and sixty agents: one of the machines is offline, and one has an older devbox. */
export const busyFrom = (from: FakeMachine) =>
  from0(BUSY).map((at) => busyAt(from, at));

/** One machine with two hundred agents. */
export const crowdFrom = (from: FakeMachine) => [
  {
    ...plain(from, "edge-1"),
    accounts: manyAccounts(Date.now()),
    otherAgents: { agents: from0(80).map(agentAt), counts: {} },
    t3Work: { counts: {}, threads: from0(120).map(threadAt) },
  } satisfies FakeMachine,
];

/** Two machines that say no agent runs on them. */
export const quietFrom = (from: FakeMachine) => [
  plain(from, "edge-1"),
  plain(from, "edge-2"),
];
