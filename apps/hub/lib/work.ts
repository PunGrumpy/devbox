import { hostName, TERMINAL } from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";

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

/** By agent and status, when each agent had last changed as it came to the status it is at. */
export type Places = ReadonlyMap<string, number>;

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

export const appSaid = (agent: FleetAgent) => {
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

export const placeSaid = ({ host, place }: FleetAgent) => {
  const kind = PLACES_IN.get(host ?? "");

  if (place === null) {
    return "";
  }

  return kind === undefined ? `, ${place}` : `, ${kind} ${place}`;
};

/** `whereOf` on a page about that one machine, which it does not name. */
export const whereHere = (agent: FleetAgent) =>
  `${appSaid(agent) ?? ""}${placeSaid(agent)}`;
