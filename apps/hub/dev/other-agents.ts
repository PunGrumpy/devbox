import type { OtherAgents } from "@/lib/machines";

type Agent = OtherAgents["agents"][number];

/** The agents outside T3 Code as a machine sends them, before the page counts what it left out. */
export interface FakeAgents {
  readonly agents: readonly Agent[];
  readonly counts: Readonly<Record<string, number>>;
}

const MINUTE = 60 * 1000;

const agent = (
  now: number,
  id: string,
  status: Agent["status"],
  minutes: number | null,
  over: Partial<Agent> = {}
) =>
  ({
    account: null,
    agent: "claude",
    app: "terminal",
    id,
    place: null,
    project: "shop",
    status,
    title: null,
    updatedAt:
      minutes === null ? null : new Date(now - minutes * MINUTE).toISOString(),
    ...over,
  }) satisfies Agent;

const counted = (agents: readonly Agent[]) =>
  ({
    agents,
    counts: Object.fromEntries(
      [...Map.groupBy(agents, ({ status }) => status)].map(
        ([status, some]) => [status, some.length] as const
      )
    ),
  }) satisfies FakeAgents;

/** One agent in each kind of app the hub knows, at every status a machine reports of them. */
export const agentsInEveryApp = (now: number) =>
  counted([
    agent(now, "a1", "waiting", 4, {
      account: "claudeAgent_2",
      app: "herdr",
      place: "Checkout",
      title: "Choose how money is rounded",
    }),
    agent(now, "a2", "waiting", 26, {
      agent: "codex",
      app: "tmux",
      place: "night",
      project: "infra",
      title: "Renew the certificates",
    }),
    agent(now, "a3", "running", 0, {
      app: "orca",
      place: "fix-login",
      project: "fix-login",
      title: "Keep a person signed in",
    }),
    agent(now, "a4", "running", 3, {
      account: "nights",
      app: "herdr",
      place: "Checkout",
      title: "Test the refund",
    }),
    agent(now, "a5", "running", 12, {
      app: "cursor",
      project: "site",
      title: "Move the menu to the left",
    }),
    agent(now, "a6", "unknown", null, { agent: "opencode" }),
    agent(now, "a7", "unknown", null, { app: null, project: "backups" }),
    agent(now, "a8", "idle", 55, {
      agent: "aider",
      app: "herdr",
      place: "Scratch",
      project: null,
    }),
    agent(now, "a9", "idle", 130, { title: "Tidy the log lines" }),
  ]);

/** `agentsInEveryApp` with the two agents of the demo's Rex session, which devbox knows more of. */
export const agentsBesideRex = (now: number) => {
  const { agents } = agentsInEveryApp(now);

  return counted([
    ...agents,
    agent(now, "a10", "waiting", 7, {
      agent: "codex",
      app: "rex",
      block: "Wants to run bun install",
      place: "devbox",
      project: "devbox",
      title: "Add a retry to the upload",
    }),
  ]);
};

/** A second machine's agents, one of them in an app the hub has no name for. */
export const agentsElsewhere = (now: number) =>
  counted([
    agent(now, "b1", "waiting", 1, {
      account: "claudeAgent_2",
      app: "zellij",
      project: "search",
      title: "Rank the results by date",
    }),
    agent(now, "b2", "running", 18, {
      agent: "codex",
      app: "warp",
      project: "api",
      title: "Drop the old webhook",
    }),
    agent(now, "b3", "idle", 400, { app: "vscode", title: "Name the jobs" }),
  ]);

/** A machine whose devbox looked and found no agent. */
export const NO_AGENTS: FakeAgents = { agents: [], counts: {} };

/** The same agents with every text as long as it comes, and many left out. */
export const worstAgents = (
  { agents, counts }: FakeAgents,
  { block, title }: { block: string; title: string }
) =>
  ({
    agents: agents.map((each, index) => ({
      ...each,
      block: each.block === undefined ? undefined : block,
      account:
        each.account === null ? null : "aleksandra-on-call-and-incidents",
      place:
        each.place === null
          ? null
          : "enterprise-monorepo-for-billing-reconciliation",
      project:
        each.project === null
          ? null
          : "enterprise-monorepo-for-billing-reconciliation",
      title: index % 3 === 2 ? "x" : title,
    })),
    counts: { ...counts, idle: 1284 },
  }) satisfies FakeAgents;
