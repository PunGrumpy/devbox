import { machineAgents } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import { t3Answers } from "@/lib/machines";
import type { App, Machine, Rex } from "@/lib/machines";
import { markOf } from "@/lib/marks";
import { APPS } from "@/lib/recipe";

/** An agent in a Rex terminal that waits for you or has failed. */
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
    version: reported?.version ?? rex?.version ?? null,
  }) satisfies AppView;

/**
 * The apps a machine's spoke reports, in the order the Add a machine sheet offers them, then any
 * app a newer spoke names, by its id. An app whose spoke could not tell whether it runs is only
 * installed: neither running nor stopped. T3 Code is not among them: a spoke never reports it,
 * and the hub knows it from the machine's state.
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

const T3_NAME = APPS.find(({ id }) => id === "t3")?.name ?? "T3 Code";

const t3Of = (machine: Machine) =>
  machine.state === "offline" ||
  (machine.t3 === null && machine.chosen?.apps.includes("t3") !== true)
    ? []
    : [
        {
          attention: [],
          detail: null,
          id: "t3",
          name: T3_NAME,
          state: t3Answers(machine) ? "running" : "stopped",
          version: machine.t3?.version ?? null,
        } satisfies AppView,
      ];

/**
 * Every app on a machine, as its marks show them. T3 Code comes first when the hub finds it or the
 * machine chose it, running while it answers and stopped otherwise. An offline machine has no T3
 * Code among them, since the hub cannot tell whether it runs there. Then come the apps its spoke
 * reports, as `appsOf` gives them.
 */
export const appsWithT3Of = (machine: Machine) => [
  ...t3Of(machine),
  ...appsOf(machine),
];

/** One round mark in a machine's row: the apps drawn with that mark, the first of them naming it. */
export interface AppCircle {
  readonly apps: readonly AppView[];
  /** True when an agent in any of its apps needs you. */
  readonly attention: boolean;
  readonly id: string;
  readonly name: string;
  /** True only when every app in it is stopped. */
  readonly stopped: boolean;
}

const CIRCLES_SHOWN = 3;

/**
 * The round marks to draw for these apps, in their order, and how many apps are left over. Apps
 * drawn with the same mark share one circle. At most `limit` circles are drawn, and `more` counts
 * the apps in the circles past them.
 */
export const circlesOf = (apps: readonly AppView[], limit = CIRCLES_SHOWN) => {
  const groups = new Map<string, AppView[]>();

  for (const app of apps) {
    const key = markOf(app.id)?.path ?? `id:${app.id}`;
    const group = groups.get(key);

    if (group === undefined) {
      groups.set(key, [app]);
    } else {
      group.push(app);
    }
  }

  const circles = [...groups.values()].flatMap((group) => {
    const [lead] = group;

    return lead === undefined
      ? []
      : [
          {
            apps: group,
            attention: group.some(({ attention }) => attention.length > 0),
            id: lead.id,
            name: lead.name,
            stopped: group.every(({ state }) => state === "stopped"),
          } satisfies AppCircle,
        ];
  });

  return {
    circles: circles.slice(0, limit),
    more: circles
      .slice(limit)
      .reduce((count, circle) => count + circle.apps.length, 0),
  };
};
