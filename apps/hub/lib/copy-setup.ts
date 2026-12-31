import { newestRun } from "@/lib/activity";
import { appOf } from "@/lib/agents";
import { appsOf } from "@/lib/apps";
import {
  accountDriverOf,
  accountToAsk,
  copyAsks,
  isAccountId,
  isBuiltIn,
} from "@/lib/copy-ask";
import type { AccountAsked } from "@/lib/copy-ask";
import { listed } from "@/lib/count";
import { driftOf, isSettingUp } from "@/lib/drift";
import { countWords } from "@/lib/host";
import { osOf } from "@/lib/machines";
import type { Account, Machine } from "@/lib/machines";
import { takesOthers } from "@/lib/other-tools";
import {
  AGENTS,
  APPS,
  isListedTool,
  toolName,
  toolsInOrder,
} from "@/lib/recipe";
import type { AgentId, AppId, Spec, Tick, ToolId } from "@/lib/recipe";
import { may } from "@/lib/roles";
import { covers, repoOf, skillOf } from "@/lib/skills";

/** The groups a copy is shown in, in the order `devbox up` and then T3 Code take them. */
export const COPY_KINDS = [
  "agents",
  "apps",
  "tools",
  "skills",
  "accounts",
  "system",
] as const;

export type CopyKind = (typeof COPY_KINDS)[number];

/** What each group of a copy is called. */
export const COPY_TITLE = {
  accounts: "Agent accounts",
  agents: "Agents",
  apps: "Apps",
  skills: "Skills",
  system: "System",
  tools: "Tools",
} satisfies Record<CopyKind, string>;

type Thing =
  | Tick
  | { readonly account: AccountAsked; readonly kind: "accounts" };

/**
 * How one thing of the machine copied from stands on the other: there already, on its way there with
 * this copy unless the person leaves it out, or not something a copy brings.
 */
export type Stand =
  | { readonly kind: "has"; readonly note: string | null }
  | {
      readonly isLeftOut: boolean;
      readonly kind: "gets";
      readonly note: string | null;
      readonly thing: Thing;
    }
  | { readonly kind: "cannot"; readonly why: string }
  | { readonly kind: "comes"; readonly why: string };

export interface CopyRow {
  readonly key: string;
  readonly kind: CopyKind;
  /** The id of its mark, or null for the machine's own system. */
  readonly mark: string | null;
  readonly name: string;
  /** What tells it from another of the same name, such as a skill's repo. */
  readonly of: string | null;
  readonly stand: Stand;
}

export interface CopyGroup {
  readonly kind: CopyKind;
  /** What the page cannot tell of this group, or null. */
  readonly note: string | null;
  readonly rows: readonly CopyRow[];
}

/** Two machines side by side, for a copy from one to the other. */
export interface SetupCopy {
  readonly groups: readonly CopyGroup[];
  /** What only the other machine has, which a copy leaves there. */
  readonly stays: readonly string[];
  /**
   * `differs` while there is something a copy brings, also one the person leaves out. `same` when the
   * other machine has every thing, and `nothing-left` when what it lacks is not for a copy to bring.
   */
  readonly verdict: "differs" | "nothing-left" | "same";
}

const HERE: Stand = { kind: "has", note: null };

const nameOf = (
  items: readonly { readonly id: string; readonly name: string }[],
  id: string
) => items.find((item) => item.id === id)?.name ?? id;

const LINUX_ONLY = new Set<AppId>(["rex", "orca"]);

const hasT3 = ({ chosen, t3 }: Machine) =>
  t3 !== null || chosen?.apps.includes("t3") === true;

type System = NonNullable<ReturnType<typeof osOf>>;

const systemText = ({ name, version }: System) =>
  version === null ? name : `${name} ${version}`;

/** What sets the machine apart from another as a start: its system, then how many accounts and skills it has. */
export const setupWords = (machine: Machine) => {
  const { accounts = [], chosen, copying } = machine;
  const os = osOf(machine);
  const held = accounts.length + (copying?.unlisted ?? 0);
  const skills = chosen?.skills?.length ?? 0;

  return [
    os === undefined ? null : systemText(os),
    held === 0 ? null : countWords(held, "account"),
    skills === 0 ? null : countWords(skills, "skill"),
  ].flatMap((words) => words ?? []);
};

/** Whether the machine says what it has, so that a copy can start from it. */
export const canCopyFrom = ({ chosen }: Machine) => chosen !== null;

type LeftOut = ReadonlySet<string>;

const gets = (thing: Thing, key: string, leftOut: LeftOut, note?: string) =>
  ({
    isLeftOut: leftOut.has(key),
    kind: "gets",
    note: note ?? null,
    thing,
  }) satisfies Stand;

interface Between {
  readonly from: Machine;
  readonly leftOut: LeftOut;
  readonly to: Machine;
}

type Onto = Omit<Between, "from">;

const agentStand = ({ leftOut, to }: Onto, id: AgentId, key: string) => {
  const isMissing = driftOf(to)?.missing.agents.includes(id) === true;

  return to.chosen?.agents.includes(id) === true && !isMissing
    ? HERE
    : gets(
        { id, kind: "agents" },
        key,
        leftOut,
        noteOf(isMissing, to.installed?.agents.includes(id) === true)
      );
};

const agentRows = (between: Between) => {
  const has = new Set(between.from.chosen?.agents);

  return AGENTS.flatMap(({ id, name }) => {
    if (!has.has(id)) {
      return [];
    }

    const key = `agents/${id}`;

    return {
      key,
      name,
      kind: "agents",
      mark: id,
      of: null,
      stand: agentStand(between, id, key),
    } satisfies CopyRow;
  });
};

const noteOf = (isMissing: boolean, isThere: boolean) => {
  if (isMissing) {
    return "Chosen there, but not installed";
  }

  return isThere ? "There already, and stays from now on" : undefined;
};

const appStand = (
  { leftOut, to }: Onto,
  { id, name }: { readonly id: AppId; readonly name: string },
  key: string
) => {
  const isChosen = to.chosen?.apps.includes(id) === true;

  if (id === "t3") {
    return to.t3 !== null || (isChosen && to.state === "offline")
      ? HERE
      : gets(
          { id, kind: "apps" },
          key,
          leftOut,
          isChosen ? "Chosen there, but not running" : undefined
        );
  }

  const there = appsOf(to).find((app) => app.id === id);

  if (isChosen && there !== undefined) {
    return {
      kind: "has",
      note: there.state === "stopped" ? "Not running there" : null,
    } satisfies Stand;
  }

  if (to.kind === "mac" && LINUX_ONLY.has(id)) {
    return {
      kind: "cannot",
      why: `devbox sets up ${name} on Linux only.`,
    } satisfies Stand;
  }

  return gets(
    { id, kind: "apps" },
    key,
    leftOut,
    noteOf(isChosen, there !== undefined)
  );
};

const appRows = (between: Between) => {
  const { from } = between;
  const has = new Set(from.chosen?.apps);

  return APPS.flatMap((app) => {
    if (!has.has(app.id) && !(app.id === "t3" && hasT3(from))) {
      return [];
    }

    const key = `apps/${app.id}`;

    return {
      key,
      kind: "apps",
      mark: app.id,
      name: app.name,
      of: null,
      stand: appStand(between, app, key),
    } satisfies CopyRow;
  });
};

const toolStand = ({ leftOut, to }: Onto, id: ToolId, key: string) => {
  const drift = driftOf(to);
  const isMissing = drift?.missing.tools.includes(id) === true;

  if (to.chosen?.tools.includes(id) === true && !isMissing) {
    return HERE;
  }

  return !isListedTool(id) && !takesOthers(to)
    ? ({
        kind: "cannot",
        why: `${to.name} runs an older devbox, which takes only the tools on devbox's own list. Update devbox there first.`,
      } satisfies Stand)
    : gets(
        { id, kind: "tools" },
        key,
        leftOut,
        noteOf(isMissing, drift?.extra.tools.includes(id) === true)
      );
};

const toolRows = (between: Between) =>
  toolsInOrder(between.from.chosen?.tools ?? []).map((id) => {
    const key = `tools/${id}`;

    return {
      key,
      kind: "tools",
      mark: id,
      name: toolName(id),
      of: null,
      stand: toolStand(between, id, key),
    } satisfies CopyRow;
  });

const lastRunFailed = (machine: Machine) => {
  const newest = newestRun(machine);

  return newest?.status === "failed" && newest.what !== "install";
};

const skillRows = ({ from, leftOut, to }: Between) => {
  const isUnsure = lastRunFailed(to);

  return (from.chosen?.skills ?? []).map((ref) => {
    const key = `skills/${ref}`;
    const isChosen = covers(to.chosen?.skills ?? [], ref);

    return {
      kind: "skills",
      mark: null,
      name: skillOf(ref) ?? "Every skill",
      of: repoOf(ref),
      stand:
        isChosen && !isUnsure
          ? HERE
          : gets(
              { id: ref, kind: "skills" },
              key,
              leftOut,
              isChosen ? "Chosen there, but its last run failed" : undefined
            ),
      key,
    } satisfies CopyRow;
  });
};

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const inT3There = ({ to }: Between) =>
  `Add it in T3 Code on ${to.name} to have it there.`;

const thereAlready = (
  between: Between,
  account: Account,
  there: Account | undefined
) => {
  const { to } = between;

  if (there === undefined) {
    return to.copying?.off.includes(account.id) === true
      ? ({ kind: "has", note: "Turned off there" } satisfies Stand)
      : null;
  }

  if (there.id !== account.id || there.driver !== account.driver) {
    return {
      kind: "cannot",
      why: `T3 Code on ${to.name} has another account by its id, ${there.id}, and a copy changes none that is there.`,
    } satisfies Stand;
  }

  return {
    kind: "has",
    note: there.name === account.name ? null : `Called ${there.name} there`,
  } satisfies Stand;
};

interface Needs {
  readonly isLeftOut: (id: string) => boolean;
  readonly isThere: (id: string) => boolean;
}

const needsOf = (rows: readonly CopyRow[], to: Machine) => {
  const stands = new Map(rows.map(({ mark, stand }) => [mark, stand]));
  const installed = new Set<string>(to.installed?.agents);

  return {
    isLeftOut: (id) => {
      const stand = stands.get(id);

      return stand?.kind === "gets" && stand.isLeftOut;
    },
    isThere: (id) => {
      const stand = stands.get(id);

      if (stand?.kind === "has" || installed.has(id)) {
        return true;
      }

      return (
        (stand?.kind === "gets" && !stand.isLeftOut) ||
        (id === "t3" && to.t3 !== null)
      );
    },
  } satisfies Needs;
};

const lacking = (needs: Needs, app: string, { to }: Between) => {
  const missing = [app, "t3"].filter((id) => !needs.isThere(id));

  if (missing.length === 0) {
    return null;
  }

  const names = listed(missing.map((id) => nameOf([...AGENTS, ...APPS], id)));

  return missing.some(needs.isLeftOut)
    ? `It needs ${names}, which this copy leaves out.`
    : `It needs ${names} on ${to.name} first.`;
};

const accountStand = (
  between: Between,
  needs: Needs,
  account: Account,
  key: string
) => {
  const { leftOut, to } = between;
  const app = appOf(account.driver);
  const agent = nameOf(AGENTS, app);
  const driver = accountDriverOf(account.driver);

  const already = thereAlready(
    between,
    account,
    to.accounts?.find(({ id }) => sameId(id, account.id))
  );

  if (already !== null) {
    return already;
  }

  const lacks = lacking(needs, app, between);

  if (isBuiltIn(account.id)) {
    return lacks === null
      ? ({
          kind: "comes",
          why: `T3 Code makes it by itself, once it finds ${agent} there.`,
        } satisfies Stand)
      : ({ kind: "cannot", why: lacks } satisfies Stand);
  }

  if (driver === null) {
    return {
      kind: "cannot",
      why: `A copy brings accounts of Claude Code and Codex only. ${inT3There(between)}`,
    } satisfies Stand;
  }

  if (!isAccountId(account.id)) {
    return {
      kind: "cannot",
      why: `Its id in T3 Code is not one devbox can use as a folder. ${inT3There(between)}`,
    } satisfies Stand;
  }

  if (lacks !== null) {
    return { kind: "cannot", why: lacks } satisfies Stand;
  }

  const asked = accountToAsk(account, driver);

  return gets(
    { account: asked, kind: "accounts" },
    key,
    leftOut,
    (to.copying?.unlisted ?? 0) > 0
      ? "Stays as it is if it is there already"
      : renamed(account, asked)
  );
};

const renamed = (account: Account, asked: AccountAsked) =>
  asked.name === account.name ? undefined : `Called ${asked.name} there`;

const offRow = ({ from, to }: Between, id: string) =>
  ({
    key: `accounts/${id}`,
    kind: "accounts",
    mark: "t3",
    name: id,
    of: null,
    stand:
      to.accounts?.some((account) => account.id === id) === true ||
      to.copying?.off.includes(id) === true
        ? HERE
        : {
            kind: "cannot",
            why: `It is turned off in T3 Code on ${from.name}. Turn it on there to copy it.`,
          },
  }) satisfies CopyRow;

const accountRows = (between: Between, others: readonly CopyRow[]) => {
  const { from, to } = between;
  const needs = needsOf(others, to);

  const on = (from.accounts ?? []).map((account) => {
    const key = `accounts/${account.id}`;

    return {
      kind: "accounts",
      mark: appOf(account.driver),
      name: account.name,
      of: null,
      stand: accountStand(between, needs, account, key),
      key,
    } satisfies CopyRow;
  });

  const off = (from.copying?.off ?? []).filter((id) => !isBuiltIn(id));

  return [...on, ...off.map((id) => offRow(between, id))];
};

const thereRuns = (there: System | undefined) =>
  there === undefined
    ? "does not say what it runs"
    : `runs ${systemText(there)}`;

const systemRows = ({ from, to }: Between) => {
  const has = osOf(from);
  const there = osOf(to);

  if (has === undefined) {
    return [];
  }

  const isSame = there?.id === has.id && there.version === has.version;

  const system: CopyRow = {
    key: "system/os",
    kind: "system",
    mark: null,
    name: systemText(has),
    of: null,
    stand: isSame
      ? HERE
      : {
          kind: "cannot",
          why: `${to.name} ${thereRuns(there)}. A copy changes no system.`,
        },
  };

  if (has.t3os === undefined) {
    return [system];
  }

  return [
    system,
    {
      key: "system/t3os",
      kind: "system",
      mark: null,
      name: `t3os ${has.t3os}`,
      of: null,
      stand:
        there?.t3os === undefined
          ? { kind: "cannot", why: T3OS_WHY }
          : {
              kind: "has",
              note: there.t3os === has.t3os ? null : `${there.t3os} there`,
            },
    } satisfies CopyRow,
  ];
};

/** Why devbox brings no t3os, which stays true wherever the page says it. */
export const T3OS_WHY =
  "It has an installer of its own, which erases the whole disk. devbox never installs it.";

const accountsNote = ({ from }: Between) => {
  if (from.accounts === undefined && hasT3(from)) {
    return `${from.name} does not say which accounts it has.`;
  }

  const unlisted = from.copying?.unlisted ?? 0;

  return unlisted === 0
    ? null
    : `${from.name} has ${countWords(unlisted, "more account")} than it tells the hub of, so ${unlisted === 1 ? "that one is" : "those are"} not here.`;
};

const skillsNote = ({ from }: Between) =>
  from.chosen?.skills === null
    ? `${from.name} runs a devbox that does not say its skills.`
    : null;

const staysOf = ({ from, to }: Between) => {
  const { chosen } = to;

  if (chosen === null) {
    return [];
  }

  const has = new Set<string>([
    ...(from.chosen?.agents ?? []),
    ...(from.chosen?.apps ?? []),
    ...(from.chosen?.tools ?? []),
    ...(hasT3(from) ? ["t3"] : []),
  ]);

  const skills = (chosen.skills ?? []).filter(
    (ref) => !covers(from.chosen?.skills ?? [], ref)
  ).length;

  const accounts = (to.accounts ?? []).filter(
    ({ id }) =>
      !isBuiltIn(id) &&
      from.accounts?.some((account) => account.id === id) !== true
  ).length;

  const chose = new Set<string>([...chosen.agents, ...chosen.apps]);

  return [
    ...[...AGENTS, ...APPS].flatMap(({ id, name }) =>
      chose.has(id) && !has.has(id) ? [name] : []
    ),
    ...toolsInOrder(chosen.tools).flatMap((id) =>
      has.has(id) ? [] : [toolName(id)]
    ),
    ...(skills === 0 ? [] : [countWords(skills, "skill")]),
    ...(accounts === 0 ? [] : [countWords(accounts, "account")]),
  ];
};

const verdictOf = (groups: readonly CopyGroup[]) => {
  const stands = groups.flatMap(({ rows }) => rows.map(({ stand }) => stand));

  if (stands.some(({ kind }) => kind === "gets")) {
    return "differs" as const;
  }

  return stands.every(({ kind }) => kind === "has") &&
    groups.every(({ note }) => note === null)
    ? ("same" as const)
    : ("nothing-left" as const);
};

const NOTHING: LeftOut = new Set();

/**
 * What a copy from `from` to `to` does, thing by thing in the order `from` has them, by what the two
 * machines report now. So a copy that stopped halfway, or one another page started, reads the same as
 * one that never ran: what is there is there, and what is not can be asked for. `leftOut` holds the
 * keys of the rows the person leaves out.
 */
export const setupCopy = (
  from: Machine,
  to: Machine,
  leftOut: LeftOut = NOTHING
) => {
  const between = { from, leftOut, to } satisfies Between;
  const agents = agentRows(between);
  const apps = appRows(between);

  const all: readonly CopyGroup[] = [
    { kind: "agents", note: null, rows: agents },
    { kind: "apps", note: null, rows: apps },
    { kind: "tools", note: null, rows: toolRows(between) },
    {
      kind: "skills",
      note: skillsNote(between),
      rows: skillRows(between),
    },
    {
      kind: "accounts",
      note: accountsNote(between),
      rows: accountRows(between, [...agents, ...apps]),
    },
    { kind: "system", note: null, rows: systemRows(between) },
  ];

  const groups = all.filter(
    ({ note, rows }) => note !== null || rows.length > 0
  );

  return {
    groups,
    stays: staysOf(between),
    verdict: verdictOf(groups),
  } satisfies SetupCopy;
};

/** One agent, app or tool, as the Marketplace adds it to a machine. */
export type OneTick = Exclude<Tick, { readonly kind: "skills" }>;

const oneStand = (tick: OneTick, to: Machine, key: string) => {
  const onto = { leftOut: NOTHING, to } satisfies Onto;

  if (tick.kind === "agents") {
    return agentStand(onto, tick.id, key);
  }

  return tick.kind === "tools"
    ? toolStand(onto, tick.id, key)
    : appStand(onto, { id: tick.id, name: nameOf(APPS, tick.id) }, key);
};

/** What names `tick` among the rows of a copy. */
export const keyOfTick = ({ id, kind }: OneTick) => `${kind}/${id}`;

/** A copy that brings `tick` alone to `to`, whether or not another machine has it. */
export const oneCopy = (tick: OneTick, to: Machine) => {
  const key = keyOfTick(tick);

  const row: CopyRow = {
    key,
    kind: tick.kind,
    mark: tick.id,
    name:
      tick.kind === "tools"
        ? toolName(tick.id)
        : nameOf([...AGENTS, ...APPS], tick.id),
    of: null,
    stand: oneStand(tick, to, key),
  };

  const groups = [{ kind: tick.kind, note: null, rows: [row] }];

  return { groups, stays: [], verdict: verdictOf(groups) } satisfies SetupCopy;
};

/** The rows a copy brings, with those the person leaves out. */
export const bringable = (rows: readonly CopyRow[]) =>
  rows.filter(({ stand }) => stand.kind === "gets");

const picksOf = ({ groups }: Pick<SetupCopy, "groups">) =>
  groups.flatMap(({ rows }) =>
    rows.flatMap(({ key, stand }) =>
      stand.kind === "gets" && !stand.isLeftOut
        ? [{ key, thing: stand.thing }]
        : []
    )
  );

/** The keys of the rows this copy brings now. */
export const pickedKeys = (copy: Pick<SetupCopy, "groups">) =>
  picksOf(copy).map(({ key }) => key);

const ticksIn = (things: readonly Thing[]) =>
  ({
    agents: things.flatMap((thing) =>
      thing.kind === "agents" ? [thing.id] : []
    ),
    apps: things.flatMap((thing) => (thing.kind === "apps" ? [thing.id] : [])),
    skills: things.flatMap((thing) =>
      thing.kind === "skills" ? [thing.id] : []
    ),
    tools: things.flatMap((thing) =>
      thing.kind === "tools" ? [thing.id] : []
    ),
  }) satisfies Spec;

/** The requests that carry this copy, in order. `restart` says a person agreed that T3 Code restarts. */
export const asksOf = (copy: Pick<SetupCopy, "groups">, restart: boolean) => {
  const things = picksOf(copy).map(({ thing }) => thing);

  return copyAsks({
    ...ticksIn(things),
    accounts: things.flatMap((thing) =>
      thing.kind === "accounts" ? [thing.account] : []
    ),
    restart,
  });
};

/** The accounts alone, for a machine that has just joined with the rest. */
export const onlyAccounts = (copy: SetupCopy) => {
  const groups = copy.groups.filter(({ kind }) => kind === "accounts");

  return { ...copy, groups, verdict: verdictOf(groups) } satisfies SetupCopy;
};

/**
 * What of this copy has T3 Code restart on `to`, by name, which ends the agent sessions open in it.
 * `devbox up` restarts a T3 Code that runs for an agent it installs, since T3 Code looks for agents as
 * it starts, and for Board, whose address its agents are given.
 */
export const restartsFor = (copy: Pick<SetupCopy, "groups">, to: Machine) => {
  if (to.t3 === null || to.chosen?.apps.includes("t3") !== true) {
    return [];
  }

  const installed = new Set<string>(to.installed?.agents);

  return picksOf(copy).flatMap(({ thing }) => {
    if (thing.kind === "agents" && !installed.has(thing.id)) {
      return [nameOf(AGENTS, thing.id)];
    }

    return thing.kind === "apps" && thing.id === "board"
      ? [nameOf(APPS, thing.id)]
      : [];
  });
};

/** Why a machine takes no copy as it is now. */
export type NoCopy =
  | "busy"
  | "not-set-up"
  | "offline"
  | "old"
  | "role"
  | "silent"
  | "untrusted";

/** Why `to` takes no copy now from anybody, by what stands in the way first, or null when it does. */
export const notReady = (to: Machine) => {
  if (to.state === "offline") {
    return "offline" satisfies NoCopy;
  }

  if (to.spoke === null) {
    return "silent" satisfies NoCopy;
  }

  if (to.spoke === "untrusted") {
    return "untrusted" satisfies NoCopy;
  }

  if (to.chosen === null && to.daemon !== undefined) {
    return "not-set-up" satisfies NoCopy;
  }

  if (to.chosen === null || to.copying === undefined) {
    return "old" satisfies NoCopy;
  }

  return isSettingUp(to) ? ("busy" satisfies NoCopy) : null;
};

/** Why `to` takes no copy now, by what stands in the way first, or null when it takes one. */
export const cannotTake = (to: Machine) =>
  may(to.role, "copy") ? notReady(to) : ("role" satisfies NoCopy);
