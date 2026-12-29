import { accountTrouble } from "@/lib/accounts";
import { AGENT_STATUSES, hostName, TERMINAL, threadKey } from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import { span } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

/** A piece of work: the agent at it, and the helpers it started that ask nothing of a person. */
export interface Work {
  readonly agent: FleetAgent;
  readonly helpers: readonly FleetAgent[];
  /** The agent's own status, or a helper's that comes before it, since the work goes on while one works. */
  readonly status: AgentStatus;
}

/** The work at one status. */
export interface WorkGroup {
  readonly status: AgentStatus;
  readonly work: readonly Work[];
}

const collator = new Intl.Collator("en", { numeric: true });

const rankOf = ({ status }: FleetAgent) => AGENT_STATUSES.indexOf(status);

const asksForYou = ({ status }: FleetAgent) =>
  status === "blocked" || status === "failed";

type ParentOf = (agent: FleetAgent) => FleetAgent | undefined;

const startedItself = (agent: FleetAgent, parentOf: ParentOf) => {
  const seen = new Set<FleetAgent>();
  let above = parentOf(agent);

  while (above !== undefined && !seen.has(above)) {
    seen.add(above);
    above = parentOf(above);
  }

  return seen.has(agent);
};

const rowOf = (agent: FleetAgent, parentOf: ParentOf): FleetAgent => {
  const parent = parentOf(agent);

  return parent === undefined ||
    asksForYou(agent) ||
    startedItself(agent, parentOf)
    ? agent
    : rowOf(parent, parentOf);
};

const firstStatus = (agents: readonly FleetAgent[]) =>
  AGENT_STATUSES[Math.min(...agents.map(rankOf))] ?? "unknown";

/**
 * `agents` with each helper under the one that started it, however many started each other between
 * them. A helper is a row of its own when it waits or failed, and when the one that started it is not
 * in the list.
 */
export const withHelpers = (agents: readonly FleetAgent[]) => {
  const byKey = new Map(agents.map((agent) => [agent.key, agent]));

  const parentOf = ({ machine, thread }: FleetAgent) =>
    thread === null || thread.parent === null
      ? undefined
      : byKey.get(threadKey(machine, thread.parent));

  const helpers = new Map<FleetAgent, FleetAgent[]>();

  for (const agent of agents) {
    const row = rowOf(agent, parentOf);
    const held = helpers.get(row) ?? [];

    helpers.set(row, row === agent ? held : [...held, agent]);
  }

  return [...helpers].map(
    ([agent, held]) =>
      ({
        agent,
        helpers: held,
        status: firstStatus([agent, ...held]),
      }) satisfies Work
  );
};

/** When an agent last changed, or null for one that nothing says it of, such as one only Rex reports. */
export const changedAt = ({ updatedAt }: FleetAgent) => {
  const at = Date.parse(updatedAt ?? "");

  return Number.isNaN(at) ? null : at;
};

/** By agent and status, when each agent had last changed as it came to the status it is at. */
export type Places = ReadonlyMap<string, number>;

export const NO_PLACES: Places = new Map();

const placeKey = ({ key, status }: FleetAgent) => [status, key].join("\n");

/**
 * Where each of `agents` stands in its group. One that was there `before` keeps its place, so a row
 * moves only when its own status does and never because the time of another changed. Hands back
 * `before` when nothing came or went.
 */
export const placesOf = (agents: readonly FleetAgent[], before: Places) => {
  const places: Places = new Map(
    agents.map((agent) => {
      const key = placeKey(agent);

      return [key, before.get(key) ?? changedAt(agent) ?? 0];
    })
  );

  return places.size === before.size &&
    [...places.keys()].every((key) => before.has(key))
    ? before
    : places;
};

/**
 * `work` in its groups, waiting for you first, and in each group the one that came last first, with
 * its helpers in the same order. An agent with no time comes after those that have one.
 */
export const groupsOf = (work: readonly Work[], places: Places) => {
  const placeOf = (agent: FleetAgent) => places.get(placeKey(agent)) ?? 0;

  const inPlace = (one: FleetAgent, other: FleetAgent) =>
    placeOf(other) - placeOf(one) || collator.compare(one.key, other.key);

  const placed = work
    .map(
      (each) =>
        ({
          ...each,
          helpers: each.helpers.toSorted(
            (one, other) => rankOf(one) - rankOf(other) || inPlace(one, other)
          ),
        }) satisfies Work
    )
    .toSorted((one, other) => inPlace(one.agent, other.agent));

  return AGENT_STATUSES.flatMap((status) => {
    const at = placed.filter((each) => each.status === status);

    return at.length === 0 ? [] : [{ status, work: at } satisfies WorkGroup];
  });
};

const isNamed = (label: string | null): label is string =>
  label !== null && label.trim() !== "";

/** What a row is called: the title of the thread or the session, else the agent's own name. */
export const titleOf = ({ name, session: { label } }: FleetAgent) =>
  isNamed(label) ? label : name;

const PLACES_IN = new Map([
  ["herdr", "workspace"],
  ["orca", "worktree"],
  ["rex", "session"],
  ["tmux", "session"],
]);

const whatIsThere = ({ name, project, session: { label } }: FleetAgent) =>
  project ?? (isNamed(label) ? name : null);

/** Whether a row must still say which agent it is, since neither its title nor `whereOf` does. */
export const isAgentUnsaid = (agent: FleetAgent) =>
  agent.project !== null && isNamed(agent.session.label);

const appSaid = (agent: FleetAgent) => {
  const { host } = agent;
  const what = whatIsThere(agent);

  if (host === null) {
    return what;
  }

  if (what !== null) {
    return `${what} in ${hostName(host)}`;
  }

  return host === TERMINAL ? "A terminal" : hostName(host);
};

const placeSaid = ({ host, place }: FleetAgent) => {
  const kind = PLACES_IN.get(host ?? "");

  if (place === null) {
    return "";
  }

  return kind === undefined ? `, ${place}` : `, ${kind} ${place}`;
};

/**
 * Where the work is, such as `shop in herdr on edge-7, workspace Checkout`. It starts with the project,
 * or with the agent where the title is not already its name.
 */
export const whereOf = (agent: FleetAgent) => {
  const said = appSaid(agent);

  const where =
    said === null ? `On ${agent.machine}` : `${said} on ${agent.machine}`;

  return `${where}${placeSaid(agent)}`;
};

/** `whereOf` on a page about that one machine, which it does not name. */
export const whereHere = (agent: FleetAgent) =>
  `${appSaid(agent) ?? ""}${placeSaid(agent)}`;

/** Where to go to an agent that nothing opens, such as `in herdr on edge-7, workspace Checkout`. */
export const wayTo = (agent: FleetAgent) => {
  const { host, machine } = agent;
  const app = host === null ? "" : `in ${hostName(host)} `;

  return `${app}on ${machine}${placeSaid(agent)}`;
};

/** An agent's pull request, such as `#214 open`, or null. */
export const pullRequestText = ({ thread }: FleetAgent) => {
  const pullRequest = thread?.pullRequest ?? null;

  if (pullRequest === null) {
    return null;
  }

  const { number, state } = pullRequest;

  return state === "unknown" ? `#${number}` : `#${number} ${state}`;
};

/** Why an agent that failed cannot simply run again, where its account shows it, or null. */
export const stoppedBy = ({ status, thread }: FleetAgent, now: number) =>
  status === "failed" && thread !== null && thread.account !== null
    ? accountTrouble(thread.account, now)
    : null;

const MINUTE_MS = 60 * 1000;

/** How long since `at`, such as `4m`, and `now` for less than a minute. */
export const sinceText = (at: number, now: number) =>
  now - at < MINUTE_MS ? "now" : span(now - at);

/** Where a row leads: the agent in the app it runs in, or its machine where nothing opens it. */
export const rowLink = ({ link, machine }: FleetAgent) =>
  link === null
    ? {
        href: hrefOf({ kind: "machine", name: machine, tab: "overview" }),
        isAway: false,
      }
    : { href: link, isAway: true };

const wordsOf = (agent: FleetAgent) => [
  titleOf(agent),
  agent.name,
  agent.machine,
  agent.project ?? "",
  agent.account ?? "",
  agent.host === null ? "" : hostName(agent.host),
  agent.place ?? "",
  pullRequestText(agent) ?? "",
];

/**
 * The work among `agents` whose title, agent, project, app, place, account, machine or pull request
 * holds `query`, whatever its case and the spaces around it. An empty query finds all of it. What a search
 * finds is a row of its own, so a helper it finds is never under the row that started it.
 */
export const workFound = (agents: readonly FleetAgent[], query: string) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return wanted === ""
    ? withHelpers(agents)
    : agents.flatMap((agent) =>
        wordsOf(agent).some((text) =>
          text.toLocaleLowerCase("en").includes(wanted)
        )
          ? [{ agent, helpers: [], status: agent.status } satisfies Work]
          : []
      );
};
