import { countText } from "@/lib/count";
import { machineNamed, threadLink } from "@/lib/machines";
import type { Account, Machine, Rex, T3Thread } from "@/lib/machines";
import { AGENTS, APPS } from "@/lib/recipe";
import { remember } from "@/lib/same";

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

/**
 * One coding agent, with its machine and what it works in, whose name is the session's label: a T3 Code
 * thread, the session of a Rex terminal, or what the agent itself calls its session.
 */
export interface FleetAgent {
  /** What the account it runs on is called, or null for the usual one and where nothing says. */
  readonly account: string | null;
  /** The agent it is, such as `claude`, or null when nothing names one. */
  readonly app: string | null;
  /** The app it runs in, such as `herdr`, or null where nothing says. */
  readonly host: string | null;
  readonly key: string;
  /** What opens it in the app it runs in, or null for an app with no address of its own. */
  readonly link: string | null;
  readonly machine: string;
  readonly name: string;
  /** Where in that app it is, such as the herdr workspace, or null where nothing says. */
  readonly place: string | null;
  readonly project: string | null;
  readonly session: { readonly id: string; readonly label: string | null };
  readonly status: AgentStatus;
  /** Null for an agent T3 Code does not run. */
  readonly thread: FleetThread | null;
  readonly updatedAt: string | null;
}

/** What only a T3 Code thread has, with the account it runs on, where the machine reports it. */
export interface FleetThread extends Pick<T3Thread, "parent" | "pullRequest"> {
  readonly account: Account | null;
}

interface Fleet {
  readonly machines: readonly Machine[];
}

const collator = new Intl.Collator("en", { numeric: true });

const AGENT_NAMES = new Map<string, string>(
  AGENTS.map(({ id, name }) => [id, name])
);

const programName = (app: string | null, name: string) => {
  if (app !== null && app.trim() !== "") {
    return AGENT_NAMES.get(app) ?? app;
  }

  return (
    name.split("/").findLast((part) => part.trim() !== "") ??
    "A program with no name"
  );
};

/** The app an agent runs in, as `OtherAgent` names it for a terminal of no app devbox knows. */
export const TERMINAL = "terminal";

const HOST_NAMES = new Map<string, string>([
  ...APPS.map(({ id, name }) => [id, name] as const),
  ["cursor", "Cursor"],
  ["screen", "GNU Screen"],
  [TERMINAL, "a terminal"],
  ["vscode", "VS Code"],
  ["zed", "Zed"],
  ["zellij", "Zellij"],
]);

/** What the app an agent runs in is called, such as `T3 Code` for `t3`. */
export const hostName = (host: string) => HOST_NAMES.get(host) ?? host;

type Program = Rex["sessions"][number]["programs"][number];

const isAgent = ({ app, status }: Program) => app !== null || status !== null;

const reportingRex = ({ rex, state }: Machine) =>
  state === "offline" ? null : rex;

const reportingOthers = ({ otherAgents, state }: Machine) =>
  state === "offline" ? null : (otherAgents ?? null);

const NO_BLOCKS: ReadonlySet<string> = new Set();

/**
 * The agents Rex reports on one machine, in the order it lists them, but those in the blocks of
 * `except`. An agent is a program Rex names an app or a status for, so a shell or an editor in a
 * terminal is not one. A machine with no Rex, or one that is offline, has none, since what the hub last
 * heard from an offline machine is old.
 */
export const rexAgents = (machine: Machine, except = NO_BLOCKS) => {
  const rex = reportingRex(machine);

  if (rex === null) {
    return [];
  }

  return rex.sessions.flatMap(({ id, label, programs }) =>
    programs.flatMap((program, index) =>
      isAgent(program) && !except.has(program.block ?? "")
        ? [
            {
              account: null,
              app: program.app,
              host: "rex",
              key: [
                machine.name,
                id,
                program.block === undefined ? "index" : "block",
                program.block ?? index,
              ].join("\n"),
              link: null,
              machine: machine.name,
              name: programName(program.app, program.name),
              place: null,
              project: null,
              session: { id, label },
              status: program.status ?? "unknown",
              thread: null,
              updatedAt: null,
            } satisfies FleetAgent,
          ]
        : []
    )
  );
};

const THREAD_STATUS = {
  failed: "failed",
  idle: "idle",
  running: "working",
  unknown: "unknown",
  waiting: "blocked",
} satisfies Record<T3Thread["status"], AgentStatus>;

const DRIVER_APPS = new Map([
  ["antigravity", "agy"],
  ["claudeAgent", "claude"],
]);

/** The app a T3 Code driver runs, such as `claude` for `claudeAgent`. */
export const appOf = (driver: string) => DRIVER_APPS.get(driver) ?? driver;

const reportingT3 = ({ state, t3Work }: Machine) =>
  state === "offline" || t3Work === undefined || t3Work.unread !== null
    ? null
    : t3Work;

/** The key of the agent in a T3 Code thread, which its helpers name it by. */
export const threadKey = (machine: string, id: string) =>
  [machine, "thread", id].join("\n");

const accountsOf = ({ accounts }: Machine) =>
  new Map(accounts?.map((each) => [each.id, each]));

const threadAgents = (machine: Machine) => {
  const accounts = accountsOf(machine);

  return (reportingT3(machine)?.threads ?? []).map((thread) => {
    const account =
      thread.account === null ? null : (accounts.get(thread.account) ?? null);

    const driver = account?.driver ?? thread.account;

    const app = driver === null ? null : appOf(driver);

    return {
      app,
      account: account?.name ?? null,
      host: "t3",
      key: threadKey(machine.name, thread.id),
      link: threadLink(machine, thread),
      machine: machine.name,
      name: programName(app, "An agent in T3 Code"),
      place: null,
      project: thread.project,
      session: { id: thread.id, label: thread.title },
      status: THREAD_STATUS[thread.status],
      thread: {
        account,
        parent: thread.parent,
        pullRequest: thread.pullRequest,
      },
      updatedAt: thread.updatedAt,
    } satisfies FleetAgent;
  });
};

const otherAgents = (machine: Machine) => {
  const accounts = accountsOf(machine);

  return (reportingOthers(machine)?.agents ?? []).map(
    ({ account, agent, app, id, place, project, status, title, updatedAt }) => {
      const isNamedByRex = app === "rex" && title === null;

      return {
        project,
        updatedAt,
        account:
          account === null ? null : (accounts.get(account)?.name ?? account),
        app: agent,
        host: app,
        key: [machine.name, "other", id].join("\n"),
        link: app === "t3" ? (machine.t3?.url ?? null) : null,
        machine: machine.name,
        name: programName(agent, ""),
        place: isNamedByRex ? null : place,
        session: { id, label: isNamedByRex ? place : title },
        status: THREAD_STATUS[status],
        thread: null,
      } satisfies FleetAgent;
    }
  );
};

/**
 * Every agent on one machine: those Rex reports, those in any other app or terminal, then T3 Code's
 * threads. One that both Rex and devbox report comes once, as devbox does, which knows more of it. An
 * offline machine has none. The Agents page, the sidebar's count and Home all read this.
 */
export const machineAgents = remember((machine: Machine) => {
  const known = new Set(
    reportingOthers(machine)?.agents.flatMap(({ block }) => block ?? [])
  );

  return [
    ...rexAgents(machine, known),
    ...otherAgents(machine),
    ...threadAgents(machine),
  ];
});

/** Every agent across the fleet, as `machineAgents` gives each machine's, by machine name. */
export const fleetAgents = ({ machines }: Fleet) =>
  machines
    .flatMap((machine) => machineAgents(machine))
    .toSorted((a, b) => collator.compare(a.machine, b.machine));

/** How many agents across the fleet wait for you. */
export const waitingCount = (fleet: Fleet) =>
  fleetAgents(fleet).filter(({ status }) => status === "blocked").length;

const NEEDS: ReadonlySet<AgentStatus> = new Set(["blocked", "failed"]);

/** Whether an agent has stopped until a person does something. */
export const needsYou = ({ status }: Pick<FleetAgent, "status">) =>
  NEEDS.has(status);

/** How many agents across the fleet need you, as the card on the Factory page counts them. */
export const needCount = (fleet: Fleet) =>
  fleetAgents(fleet).filter(needsYou).length;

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

const REASONS = [
  "offline",
  "t3Unread",
  "rexStopped",
  "rexSilent",
  "oldDevbox",
] as const;

/** Why a machine shows no agents, where the hub can tell. */
export type QuietReason = (typeof REASONS)[number];

const rexReason = ({ apps }: Machine) => {
  const app = apps.find(({ id }) => id === "rex");

  if (app === undefined) {
    return null;
  }

  return !app.running && app.judged !== false
    ? ("rexStopped" satisfies QuietReason)
    : ("rexSilent" satisfies QuietReason);
};

/** Why `machine` shows no agents, or null when it can show them or has nothing to run them with. */
export const quietReason = (machine: Machine) => {
  if (machine.state === "offline") {
    return "offline" satisfies QuietReason;
  }

  if (machine.rex !== null || reportingT3(machine) !== null) {
    return null;
  }

  const others = reportingOthers(machine);

  if (
    machine.t3Work !== undefined &&
    (others === null || others.agents.length === 0)
  ) {
    return "t3Unread" satisfies QuietReason;
  }

  if (others !== null) {
    return null;
  }

  const rex = rexReason(machine);

  if (rex !== null) {
    return rex;
  }

  return (machine.installed?.agents.length ?? 0) === 0
    ? null
    : ("oldDevbox" satisfies QuietReason);
};

const names = new Intl.ListFormat("en", { type: "conjunction" });

const SILENCE = {
  offline: (list: string, one: boolean) =>
    `${list} ${one ? "is" : "are"} offline, and the hub has no agents for ${one ? "a machine" : "machines"} it cannot reach.`,
  oldDevbox: (list: string, one: boolean) =>
    `${list} ${one ? "has" : "have"} agents installed, and an older devbox that does not say which of them run. Update it there.`,
  rexSilent: (list: string) =>
    `Rex is installed on ${list}, but the hub has no sessions from it.`,
  rexStopped: (list: string) => `Rex is installed on ${list} but not running.`,
  t3Unread: (list: string) =>
    `devbox on ${list} cannot read the threads in T3 Code there, so the hub does not show them.`,
} satisfies Record<QuietReason, (list: string, one: boolean) => string>;

const whyNoAgents = (machine: Machine) => {
  const reason = quietReason(machine);

  return reason === null ? null : SILENCE[reason](machine.name, true);
};

/** One line that names the machines that show no agents, such as `No agents from edge-3 and mac-3`. */
export const noAgentsFrom = (machines: readonly Machine[]) =>
  `No agents from ${names.format(machines.map(({ name }) => name))}`;

/**
 * Why each machine that shows no agents has none, one sentence to a reason, as `whyNoAgents` says
 * it. Every offline machine is named, as the hub keeps nothing from one that could say whether it
 * runs agents. An online machine whose devbox looked and found none is not named, nor is one with
 * neither agents nor Rex.
 */
export const silentSentences = (machines: readonly Machine[]) =>
  REASONS.flatMap((reason) => {
    const named = machines.flatMap((machine) =>
      quietReason(machine) === reason ? [machine.name] : []
    );

    return named.length === 0
      ? []
      : [SILENCE[reason](names.format(named), named.length === 1)];
  });

const emptyOf = (machines: readonly Machine[], machine: string | null) => {
  const looked = machines.filter((each) => reportingOthers(each) !== null);

  if (looked.length > 0) {
    return `devbox finds no agent on ${names.format(looked.map(({ name }) => name))}. It looks only at what its own user runs.`;
  }

  const reporting = machines.filter((each) => reportingRex(each) !== null);
  const inT3 = machines.filter((each) => reportingT3(each) !== null);

  if (inT3.length > 0) {
    return `T3 Code has no open thread on ${names.format(inT3.map(({ name }) => name))}.`;
  }

  if (reporting.length === 0) {
    if (machine !== null) {
      return `${machine} does not say which agents run on it.`;
    }

    return machines.length === 0
      ? "No machine reports to this hub, so it sees no agents."
      : "No machine says which agents run on it. One with a newer devbox does.";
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
 * How many more agents run on `machines` than they list, in one line, or null when they list them all.
 * T3 Code's threads are not counted here.
 */
export const agentsLeftOut = (machines: readonly Machine[]) => {
  const left = machines.flatMap((machine) => {
    const more = reportingOthers(machine)?.more ?? 0;

    return more === 0 ? [] : [`${countText(more)} on ${machine.name}`];
  });

  return left.length === 0
    ? null
    : `Not listed here: ${names.format(left)}. A machine lists those that wait for you first.`;
};

/**
 * What the Agents page is about: one machine or, with null or a name the snapshot does not know,
 * every machine. It gives their agents, the machines that show none for a reason `whyNoAgents` gives,
 * and what to say when there are none, which for one machine is that reason when it has one. A name
 * the snapshot does not know comes back as `unknown`.
 */
export const fleetAgentsView = (fleet: Fleet, machine: string | null) => {
  const chosen =
    machine === null
      ? undefined
      : (machineNamed(fleet.machines, machine) ?? undefined);

  const machines = chosen === undefined ? fleet.machines : [chosen];
  const agents = fleetAgents({ machines });

  return {
    agents,
    machines,
    empty:
      agents.length === 0
        ? ((chosen === undefined ? null : whyNoAgents(chosen)) ??
          emptyOf(machines, chosen?.name ?? null))
        : null,
    machine: chosen?.name ?? null,
    silent: machines.filter((each) => quietReason(each) !== null),
    unknown: chosen === undefined ? machine : null,
  };
};

/** What each tab of the Agents page is called. */
export const AGENT_TABS = {
  all: "All",
  blocked: "Waiting",
  done: "Done",
  failed: "Failed",
  idle: "Idle",
  unknown: "Status unknown",
  working: "Working",
} satisfies Record<AgentStatus | "all", string>;
