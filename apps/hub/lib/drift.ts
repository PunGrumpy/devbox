import { newestRun } from "@/lib/activity";
import { appsOf } from "@/lib/apps";
import { listed } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, toolName, toolsInOrder } from "@/lib/recipe";
import type { AppId, Spec, ToolId } from "@/lib/recipe";

type Judged = Omit<Spec, "skills">;

/** What a machine chose and does not have, and what it still has though it no longer chose it. */
export interface Drift {
  readonly missing: Judged;
  readonly extra: Judged;
}

const kept = <Id extends string>(
  items: readonly { readonly id: Id }[],
  keep: (id: Id) => boolean
) => items.flatMap(({ id }) => (keep(id) ? [id] : []));

/**
 * The difference between what a machine chose and what is on it, each list in the page's order, or
 * null when either side is unknown: a spoke too old to say what is installed shows no drift. T3
 * Code is in neither list, since its own app mark says whether it answers. An app is missing when it
 * is not installed, or when devbox keeps it running and it is not. Skills are in neither list: only
 * the page of a machine reads which ones its folder holds, and names those that were chosen and are
 * not in it. Tools the machine does not judge, since it was set up with `--no-setup` and installs
 * none, are neither missing nor extra. The next `devbox up` takes off what was dropped, so `extra` is
 * what was dropped and is still there: on a machine that has not run since, after a removal that
 * failed and is tried again, Node.js that devbox's npm or a chosen app still runs on, or a program
 * devbox did not install, such as an agent on PATH from elsewhere.
 */
export const driftOf = (machine: Machine) => {
  const { chosen, installed } = machine;

  if (chosen === null || installed === null) {
    return null;
  }

  const apps = new Map(appsOf(machine).map(({ id, state }) => [id, state]));

  const chose = {
    agents: new Set(chosen.agents),
    apps: new Set<AppId>(chosen.apps.filter((id) => id !== "t3")),
    tools: new Set(chosen.tools),
  };

  const has = {
    agents: new Set(installed.agents),
    tools: new Set(installed.tools),
  };

  const tools = (from: ReadonlySet<ToolId>, not: ReadonlySet<ToolId>) =>
    installed.tools === null ? [] : toolsInOrder(from.difference(not));

  return {
    extra: {
      agents: kept(AGENTS, (id) => has.agents.has(id) && !chose.agents.has(id)),
      apps: kept(APPS, (id) => apps.has(id) && !chose.apps.has(id)),
      tools: tools(has.tools, chose.tools),
    },
    missing: {
      agents: kept(AGENTS, (id) => chose.agents.has(id) && !has.agents.has(id)),
      apps: kept(
        APPS,
        (id) => chose.apps.has(id) && (apps.get(id) ?? "stopped") === "stopped"
      ),
      tools: tools(chose.tools, has.tools),
    },
  } satisfies Drift;
};

/** How many agents, apps and tools a spec names. */
export const countOf = (spec: Judged) =>
  spec.agents.length + spec.apps.length + spec.tools.length;

/**
 * Whether what the machine lacks may be on its way: its newest run of `devbox up` is still going,
 * or the machine says it is still setting itself up after a run that ended. An install it runs on
 * another machine sets up that one, not this.
 */
export const isSettingUp = (machine: Machine) => {
  const newest = newestRun(machine);

  return (
    machine.settingUp === true ||
    (newest?.status === "running" && newest.what !== "install")
  );
};

/** How many things a machine in the list chose and does not have, or 0 while it is setting itself up. */
export const missingCount = (machine: Machine) => {
  const drift = driftOf(machine);

  return drift === null || isSettingUp(machine) ? 0 : countOf(drift.missing);
};

/** What a machine lacks, in the words that follow its name: "missing 3 things it chose". */
export const missingWords = (count: number) => {
  const things = count === 1 ? "one thing" : `${count} things`;

  return `missing ${things} it chose`;
};

const NAMES = new Map<string, string>(
  [...AGENTS, ...APPS].map(({ id, name }) => [id, name])
);

const nameOf = (id: string) => NAMES.get(id) ?? id;

const namesOf = (spec: Judged) => [
  ...[...spec.agents, ...spec.apps].map(nameOf),
  ...spec.tools.map(toolName),
];

/** Whether an app is on a machine and not running, though devbox keeps it running. */
export const isStoppedApp = (machine: Machine, id: string) =>
  appsOf(machine).some((app) => app.id === id && app.state === "stopped");

const lacking = (name: string, names: readonly string[]) =>
  names.length === 0
    ? null
    : `${name} chose ${listed(names)} but does not have ${names.length === 1 ? "it" : "them"}.`;

const notRunning = (names: readonly string[]) =>
  names.length === 0
    ? null
    : `${listed(names)} ${names.length === 1 ? "is" : "are"} installed but not running.`;

/**
 * What a machine chose and does not have, in a sentence, and then the apps it has that are not
 * running. Null where it lacks nothing.
 */
export const lackingWords = (machine: Machine, { missing }: Drift) => {
  const stopped = new Set(
    missing.apps.filter((id) => isStoppedApp(machine, id))
  );

  const absent = namesOf({
    ...missing,
    apps: missing.apps.filter((id) => !stopped.has(id)),
  });

  const said = [
    lacking(machine.name, absent),
    notRunning([...stopped].map(nameOf)),
  ].filter((sentence) => sentence !== null);

  return said.length === 0 ? null : said.join(" ");
};
