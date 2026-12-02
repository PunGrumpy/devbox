import type { Machine, Rex } from "@/lib/machines";
import { AGENTS } from "@/lib/recipe";

/**
 * How an agent is doing, in the order the Agents page groups them: waiting for you first, then
 * failed, working, done and idle, and last `unknown` for a status this page cannot read.
 */
export const AGENT_STATUSES = [
  "blocked",
  "failed",
  "working",
  "done",
  "idle",
  "unknown",
] as const;

export type AgentStatus = (typeof AGENT_STATUSES)[number];

/** One coding agent in a Rex terminal, with the machine and the session it runs in. */
export interface FleetAgent {
  readonly key: string;
  readonly machine: string;
  readonly name: string;
  readonly session: { readonly id: string; readonly label: string | null };
  readonly status: AgentStatus;
}

/** The part of a snapshot that holds the fleet's agents. */
export interface Fleet {
  readonly machines: readonly Machine[];
}

const collator = new Intl.Collator("en", { numeric: true });

const AGENT_NAMES = new Map<string, string>(
  AGENTS.map(({ id, name }) => [id, name])
);

/**
 * What to call a program in a Rex terminal: the agent's own name when Rex says it is one devbox
 * sets up, such as Claude Code for `claude`, else the app Rex names as it came, else the program's
 * file name, and never an empty name.
 */
export const programName = (app: string | null, name: string) => {
  if (app !== null && app.trim() !== "") {
    return AGENT_NAMES.get(app) ?? app;
  }

  return (
    name.split("/").findLast((part) => part.trim() !== "") ??
    "A program with no name"
  );
};

type Program = Rex["sessions"][number]["programs"][number];

const isAgent = ({ app, status }: Program) => app !== null || status !== null;

const reportingRex = ({ rex, state }: Machine) =>
  state === "offline" ? null : rex;

/**
 * The agents Rex reports on one machine, in the order it lists them. An agent is a program Rex
 * names an app or a status for, so a shell or an editor in a terminal is not one. A machine with no
 * Rex, or one that is offline, has none, since what the hub last heard from an offline machine is
 * old. The Agents page, the sidebar's count and Needs attention all read this.
 */
export const machineAgents = (machine: Machine) => {
  const rex = reportingRex(machine);

  if (rex === null) {
    return [];
  }

  return rex.sessions.flatMap(({ id, label, programs }) =>
    programs.flatMap((program, index) =>
      isAgent(program)
        ? [
            {
              key: [
                machine.name,
                id,
                program.block === undefined ? "index" : "block",
                program.block ?? index,
              ].join("\n"),
              machine: machine.name,
              name: programName(program.app, program.name),
              session: { id, label },
              status: program.status ?? "unknown",
            } satisfies FleetAgent,
          ]
        : []
    )
  );
};

/** Every agent across the fleet, as `machineAgents` gives each machine's, by machine name. */
export const fleetAgents = ({ machines }: Fleet) =>
  machines
    .flatMap(machineAgents)
    .toSorted((a, b) => collator.compare(a.machine, b.machine));

/** How many agents across the fleet wait for you. */
export const waitingCount = (fleet: Fleet) =>
  fleetAgents(fleet).filter(({ status }) => status === "blocked").length;

const REASONS = ["offline", "silentRex", "noRex"] as const;

type Reason = (typeof REASONS)[number];

const reasonOf = ({ apps, installed, rex, state }: Machine) => {
  if (state === "offline") {
    return "offline" satisfies Reason;
  }

  if (rex !== null) {
    return null;
  }

  if (apps.some(({ id }) => id === "rex")) {
    return "silentRex" satisfies Reason;
  }

  return (installed?.agents.length ?? 0) > 0
    ? ("noRex" satisfies Reason)
    : null;
};

const names = new Intl.ListFormat("en", { type: "conjunction" });

const SILENCE = {
  noRex: (list: string, one: boolean) =>
    `${list} ${one ? "has" : "have"} agents installed but no Rex, so the hub cannot see them run.`,
  offline: (list: string, one: boolean) =>
    `${list} ${one ? "is" : "are"} offline, and the hub has no agents for ${one ? "a machine" : "machines"} it cannot reach.`,
  silentRex: (list: string, one: boolean) =>
    `Rex is installed on ${list} but did not answer, so ${one ? "its" : "their"} agents are not here.`,
} satisfies Record<Reason, (list: string, one: boolean) => string>;

/**
 * Why a machine shows no agents, one sentence to a reason: it is offline, its Rex did not answer,
 * or it has agents installed and no Rex to report them. Every offline machine is named, as the hub
 * keeps nothing from one that could say whether it runs agents. An online machine with neither
 * agents nor Rex is not named.
 */
export const silentSentences = (machines: readonly Machine[]) =>
  REASONS.flatMap((reason) => {
    const named = machines.flatMap((machine) =>
      reasonOf(machine) === reason ? [machine.name] : []
    );

    return named.length === 0
      ? []
      : [SILENCE[reason](names.format(named), named.length === 1)];
  });

const emptyOf = (reporting: readonly Machine[], machine: string | null) => {
  if (reporting.length === 0) {
    return machine === null
      ? "No machine reports Rex, so the hub sees no agents."
      : `No agent shows for ${machine}.`;
  }

  const list = names.format(reporting.map(({ name }) => name));

  const open = reporting.some(
    (each) => (reportingRex(each)?.sessions.length ?? 0) > 0
  );

  return open
    ? `Rex runs on ${list}, with nothing running in its sessions.`
    : `Rex runs on ${list}, with no session open.`;
};

/**
 * What the Agents page shows for one machine or, with null or a name the snapshot does not know,
 * for every machine: the agents by status in the order of `AGENT_STATUSES`, why the machines that
 * show none do, and what to say when there are none. A name the snapshot does not know comes back
 * as `unknown`.
 */
export const fleetAgentsView = (fleet: Fleet, machine: string | null) => {
  const chosen = fleet.machines.find(({ name }) => name === machine);
  const machines = chosen === undefined ? fleet.machines : [chosen];
  const agents = fleetAgents({ machines });

  const reporting = machines.filter((each) => reportingRex(each) !== null);

  return {
    count: agents.length,
    empty:
      agents.length === 0 ? emptyOf(reporting, chosen?.name ?? null) : null,
    groups: AGENT_STATUSES.map((status) => ({
      agents: agents.filter((agent) => agent.status === status),
      status,
    })),
    machine: chosen?.name ?? null,
    silent: silentSentences(machines),
    unknown: chosen === undefined ? machine : null,
  };
};
