import { machineAgents } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import type { App, Machine, Rex } from "@/lib/machines";
import { APPS } from "@/lib/recipe";

/** A program in a Rex terminal that waits for you or has failed. */
export interface Attention {
  readonly key: string;
  readonly sentence: string;
  readonly status: "blocked" | "failed";
}

export interface AppView {
  readonly attention: readonly Attention[];
  readonly detail: string | null;
  readonly id: string;
  readonly name: string;
  readonly state: "installed" | "running" | "stopped";
  readonly url: string | null;
  readonly version: string | null;
}

const ATTENTION_LIMIT = 5;

const sentenceOf = (
  where: string,
  status: Attention["status"],
  count: number
) => {
  if (count === 1) {
    return status === "blocked"
      ? `${where} is waiting for you`
      : `${where} failed`;
  }

  return status === "blocked"
    ? `${where} is waiting for you, ${count} times`
    : `${where} failed, ${count} times`;
};

const attentionOf = (agents: readonly FleetAgent[]) => {
  const counts = new Map<
    string,
    { count: number; status: Attention["status"]; where: string }
  >();

  for (const { name, session, status } of agents) {
    if (status === "blocked" || status === "failed") {
      const where =
        session.label === null ? name : `${name} in ${session.label}`;

      const key = `${session.id}/${status}/${name}`;
      const seen = counts.get(key);

      counts.set(key, { count: (seen?.count ?? 0) + 1, status, where });
    }
  }

  return [...counts].map(
    ([key, { count, status, where }]) =>
      ({
        sentence: sentenceOf(where, status, count),
        key,
        status,
      }) satisfies Attention
  );
};

/** At most `limit` programs that need you, and how many more Rex holds. */
export const attentionShown = (
  attention: readonly Attention[],
  limit = ATTENTION_LIMIT
) => ({
  more: Math.max(0, attention.length - limit),
  shown: attention.slice(0, limit),
});

const sessionsOf = (count: number) =>
  count === 1 ? "1 session" : `${count} sessions`;

const linkOf = (address: string | null) =>
  address?.startsWith("https://") === true ? address : null;

const KNOWN = new Set<string>(APPS.map(({ id }) => id));

const WITHOUT_A_SERVER = new Set<string>(["herdr", "agent-browser"]);

const stateOf = (id: string, running: boolean, judged: boolean) => {
  if (WITHOUT_A_SERVER.has(id) || (!running && !judged)) {
    return "installed";
  }

  return running ? "running" : "stopped";
};

const viewOf = (
  id: string,
  name: string,
  reported: App | null,
  rex: Rex | null,
  agents: readonly FleetAgent[] = []
) =>
  ({
    id,
    name,
    attention: attentionOf(agents),
    detail: rex === null ? null : sessionsOf(rex.sessions.length),
    state: stateOf(
      id,
      rex !== null || reported?.running === true,
      reported?.judged ?? true
    ),
    url: linkOf(rex?.address ?? null),
    version: reported?.version ?? rex?.version ?? null,
  }) satisfies AppView;

/**
 * The apps a machine reports, in the order the Add a machine sheet offers them, then any app a
 * newer spoke names, by its id. An app whose spoke could not tell whether it runs is only
 * installed: neither running nor stopped.
 */
export const appsOf = (machine: Machine) => [
  ...APPS.flatMap(({ id, name }) => {
    const reported = machine.apps.find((app) => app.id === id) ?? null;
    const rex = id === "rex" ? machine.rex : null;

    return reported === null && rex === null
      ? []
      : [
          viewOf(
            id,
            name,
            reported,
            rex,
            rex === null ? [] : machineAgents(machine)
          ),
        ];
  }),
  ...machine.apps.flatMap((app) =>
    KNOWN.has(app.id) ? [] : [viewOf(app.id, app.id, app, null)]
  ),
];
