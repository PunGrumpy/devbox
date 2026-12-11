import { machineNamed } from "@/lib/machines";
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
  /** The app Rex names the program as, such as `claude`, or null when it names none. */
  readonly app: string | null;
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
              app: program.app,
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

const STEADY_TABS: ReadonlySet<AgentStatus> = new Set([
  "blocked",
  "working",
  "idle",
]);

/**
 * The tabs the Agents page offers, each with how many agents it holds: every agent first, then
 * Waiting, Working and Idle always, and Failed, Done and Status unknown only while they hold an
 * agent or are the tab the address names, in the order of `AGENT_STATUSES`.
 */
export const agentTabs = (
  agents: readonly FleetAgent[],
  current: AgentStatus | null
) => [
  { count: agents.length, key: "all" as const },
  ...AGENT_STATUSES.flatMap((status) => {
    const count = agents.filter((agent) => agent.status === status).length;

    return STEADY_TABS.has(status) || count > 0 || status === current
      ? [{ count, key: status }]
      : [];
  }),
];

/**
 * The agents whose name, session or machine holds `query`, whatever its case and the spaces
 * around it. An empty query finds every agent.
 */
export const agentsFound = (agents: readonly FleetAgent[], query: string) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return agents.filter(({ machine, name, session }) =>
    [name, session.label ?? "", machine].some((text) =>
      text.toLocaleLowerCase("en").includes(wanted)
    )
  );
};

/**
 * The most terminals a spoke reads Rex's programs from, as `MOST_BLOCKS` in the CLI's
 * `packages/machine/src/rex-client.ts` sets it. An agent in a terminal past it does not show.
 */
export const REX_TERMINALS = 20;

const REASONS = [
  "offline",
  "rexStopped",
  "rexSilent",
  "noRex",
  "noApps",
] as const;

type Reason = (typeof REASONS)[number];

const rexReason = ({ apps }: Machine) => {
  const app = apps.find(({ id }) => id === "rex");

  if (app === undefined) {
    return null;
  }

  return !app.running && app.judged !== false
    ? ("rexStopped" satisfies Reason)
    : ("rexSilent" satisfies Reason);
};

const reasonOf = (machine: Machine) => {
  if (machine.state === "offline") {
    return "offline" satisfies Reason;
  }

  if (machine.rex !== null) {
    return null;
  }

  const rex = rexReason(machine);

  if (rex !== null) {
    return rex;
  }

  if ((machine.installed?.agents.length ?? 0) === 0) {
    return null;
  }

  return machine.apps.length === 0
    ? ("noApps" satisfies Reason)
    : ("noRex" satisfies Reason);
};

const names = new Intl.ListFormat("en", { type: "conjunction" });

const SILENCE = {
  noApps: (list: string, one: boolean) =>
    `${list} ${one ? "has" : "have"} agents installed and ${one ? "reports" : "report"} no apps, so the hub cannot tell whether Rex is there.`,
  noRex: (list: string, one: boolean) =>
    `${list} ${one ? "has" : "have"} agents installed but no Rex, so the hub cannot see them run.`,
  offline: (list: string, one: boolean) =>
    `${list} ${one ? "is" : "are"} offline, and the hub has no agents for ${one ? "a machine" : "machines"} it cannot reach.`,
  rexSilent: (list: string) =>
    `Rex is installed on ${list}, but the hub has no sessions from it.`,
  rexStopped: (list: string) => `Rex is installed on ${list} but not running.`,
} satisfies Record<Reason, (list: string, one: boolean) => string>;

/**
 * Why a machine shows no agents, in one sentence, or null when nothing on it says why. Rex can be
 * installed and not running, installed with no sessions reaching the hub, or missing beside agents
 * that are installed. A spoke that reports no apps does not say whether Rex is there.
 */
export const whyNoAgents = (machine: Machine) => {
  const reason = reasonOf(machine);

  return reason === null ? null : SILENCE[reason](machine.name, true);
};

/** One line that names the machines that show no agents, such as `No agents from edge-3 and mac-3`. */
export const noAgentsFrom = (machines: readonly Machine[]) =>
  `No agents from ${names.format(machines.map(({ name }) => name))}`;

/**
 * Why each machine that shows no agents has none, one sentence to a reason, as `whyNoAgents` says
 * it. Every offline machine is named, as the hub keeps nothing from one that could say whether it
 * runs agents. An online machine with neither agents nor Rex is not named.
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
      : `${machine} reports no Rex, so the hub sees no agents there.`;
  }

  const list = names.format(reporting.map(({ name }) => name));

  const open = reporting.some(
    (each) => (reportingRex(each)?.sessions.length ?? 0) > 0
  );

  return open
    ? `Rex reports no agent on ${list}.`
    : `Rex reports no open session on ${list}.`;
};

/**
 * What the Agents page shows for one machine or, with null or a name the snapshot does not know,
 * for every machine: the agents by status in the order of `AGENT_STATUSES`, the machines that show
 * none for a reason `whyNoAgents` gives, and what to say when there are none, which for one machine
 * is that reason when it has one. A name the snapshot
 * does not know comes back as `unknown`.
 */
export const fleetAgentsView = (fleet: Fleet, machine: string | null) => {
  const chosen =
    machine === null
      ? undefined
      : (machineNamed(fleet.machines, machine) ?? undefined);

  const machines = chosen === undefined ? fleet.machines : [chosen];
  const agents = fleetAgents({ machines });

  const reporting = machines.filter((each) => reportingRex(each) !== null);

  return {
    count: agents.length,
    empty:
      agents.length === 0
        ? ((chosen === undefined ? null : whyNoAgents(chosen)) ??
          emptyOf(reporting, chosen?.name ?? null))
        : null,
    groups: AGENT_STATUSES.map((status) => ({
      agents: agents.filter((agent) => agent.status === status),
      status,
    })),
    machine: chosen?.name ?? null,
    silent: machines.filter((each) => reasonOf(each) !== null),
    unknown: chosen === undefined ? machine : null,
  };
};
