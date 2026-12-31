import { z } from "zod";

import type { Account, Machine } from "@/lib/machines";
import { requestSetups } from "@/lib/setups";
import type { SetupMachine } from "@/lib/setups-lists";

import type { Random } from "../../../../packages/cli/test/search/search";
import {
  folderOf,
  thing,
  unsaid,
  withFetched,
} from "../../../../packages/cli/test/support/setups";
import { accountOf } from "../../../../packages/machine/src/setup";
import type {
  FolderHere,
  Setup,
  SetupAsked,
  SetupEdit,
  Thing,
  ThingId,
  ThingKind,
} from "../../../../packages/machine/src/setup";
import { setupsRoute } from "../../dev/setups";
import { putShelf } from "../../dev/shelves";
import { account, setUp } from "./copying";

/** What the machines of a fleet are called. */
export const NAMES = ["desk-1", "laptop", "studio", "mini", "edge-7"] as const;

const AGENTS = ["claude", "codex", "opencode"] as const;
const APPS = ["t3", "rex", "board", "herdr"] as const;
const TOOLS = ["node", "go", "uv"] as const;

const SKILLS = [
  "acme-tools/agent-skills@review",
  "Acme-Tools/agent-skills@review",
  "acme-tools/agent-skills@plan",
  "studio-kit/skills",
  "studio-kit/skills@tidy-css",
] as const;

const ACCOUNTS = [
  { id: "claudeAgent_work", name: "Work" },
  { id: "claudeAgent_home", name: "Home" },
  { id: "claudeAgent_home_2", name: "Home" },
  { id: "claudeAgent_2", name: "Claude 2" },
  { driver: "codex", id: "codex_1", name: "นักพัฒนา" },
] as const;

const DRIVER = "claudeAgent";

const some = <Item>(random: Random, all: readonly Item[]) =>
  all.filter(() => random.int(5) < 3);

const accountsFor = (random: Random) =>
  some(random, ACCOUNTS).map(({ id, name, ...more }) =>
    account(id, name, {
      ...more,
      sameAs: random.int(3) === 0 ? undefined : random.int(3),
      signedIn: random.int(4) > 0,
    })
  ) satisfies readonly Account[];

/** Some of what the machines of these fleets have, and of what a setup of theirs may list. */
export const thingsFor = (random: Random) =>
  [
    ...some(random, AGENTS).map((id) => thing("agent", id)),
    ...some(random, APPS).map((id) => thing("app", id)),
    ...some(random, TOOLS).map((id) => thing("tool", id)),
    ...some(random, SKILLS.slice(1)).map((id) => thing("skill", id)),
    ...some(random, ACCOUNTS).map(({ id, name, ...more }) =>
      thing("account", `${"driver" in more ? more.driver : DRIVER}:${id}`, name)
    ),
  ] satisfies readonly Thing[];

const OTHERS = [
  { name: "review", source: null },
  { name: "tidy-css", source: "another-kit/skills" },
  { name: "invoice-words", source: null },
] as const;

const TROUBLES: readonly Partial<FolderHere>[] = [
  { knowsSources: false },
  { left: 3 },
  { unread: 1 },
];

const folderFor = (random: Random, refs: readonly string[]) => {
  const kept = refs.filter(() => random.int(6) > 0);
  const whole = folderOf(kept);
  const names = new Set(whole.skills.map(({ name }) => name));

  const own = OTHERS.flatMap((skill) =>
    !names.has(skill.name) && random.int(5) === 0
      ? [{ ...skill, broken: null }]
      : []
  );

  const trouble =
    random.int(8) === 0 ? TROUBLES[random.int(TROUBLES.length)] : undefined;

  const folder = { ...whole, ...trouble } satisfies FolderHere;

  return {
    ...folder,
    skills: [...whole.skills, ...own]
      .map((skill) => ({
        ...skill,
        hashes: [random.int(5) === 0 ? "b" : "a"],
        source: folder.knowsSources ? skill.source : null,
      }))
      .toSorted((a, b) => (a.name < b.name ? -1 : 1)),
  } satisfies FolderHere;
};

/** `machine` with another folder than it had, by the skills it chose. */
export const refolded = (random: Random, machine: SetupMachine) =>
  machine.folder === null
    ? machine
    : ({
        ...machine,
        folder: folderFor(
          random,
          (machine.chosen?.skills ?? []).filter((ref) => ref !== null)
        ),
      } satisfies SetupMachine);

const machineFor = (random: Random, name: string) => {
  const apps = some(random, APPS);
  const accounts = accountsFor(random);
  const neverRan = !apps.includes("t3") && random.int(3) > 0;

  const has = setUp(
    name,
    {
      apps,
      agents: some(random, AGENTS),
      skills: some(random, SKILLS),
      tools: some(random, TOOLS),
    },
    {
      accounts,
      kind: random.int(4) === 0 ? "mac" : "vm",
    }
  );

  const said: SetupMachine = neverRan ? unsaid(has) : has;

  const made: SetupMachine =
    random.int(8) === 0
      ? { ...said, folder: null, notTold: "old-devbox" }
      : refolded(random, said);

  const away = {
    ...made,
    folder: null,
    installed: null,
    notTold: "off",
    runs: null,
    spoke: null,
    state: "offline",
  } satisfies SetupMachine;

  const { accounts: _, ...unheard } = away;
  const silent = { ...unheard, chosen: null };

  return random.pick([
    made,
    made,
    made,
    made,
    away,
    silent,
  ]) satisfies SetupMachine;
};

/** Some machines of a fleet, each with some of what the others have, and one now and then that is off. */
export const fleetFor = (random: Random) =>
  NAMES.slice(0, 1 + random.int(NAMES.length)).map((name) =>
    machineFor(random, name)
  );

const knownIn = <Id extends string>(
  all: readonly Id[],
  ids: readonly string[]
) => all.filter((id) => ids.includes(id));

/** `machine` once it took `things`: an account signed out, and nothing off. */
export const taken = (machine: SetupMachine, things: readonly ThingId[]) => {
  const ids = (kind: ThingKind) =>
    things.flatMap((each) => (each.kind === kind ? [each.id] : []));

  const { accounts, chosen, installed } = machine;

  const had = setUp(machine.name, {
    agents: knownIn(AGENTS, [...(chosen?.agents ?? []), ...ids("agent")]),
    apps: knownIn(APPS, [...(chosen?.apps ?? []), ...ids("app")]),
    skills: [...(chosen?.skills ?? []), ...ids("skill")],
    tools: knownIn(TOOLS, [...(chosen?.tools ?? []), ...ids("tool")]),
  });

  const added = ids("account").map((each) => {
    const { driver, id } = accountOf(each);

    return account(id, id, { driver, signedIn: false });
  });

  const has = {
    ...machine,
    accounts: [...(accounts ?? []), ...added],
    apps: had.apps,
    chosen: had.chosen,
    folder:
      machine.folder === null
        ? null
        : withFetched(machine.folder, ids("skill")),
    installed: installed === null ? null : had.installed,
    t3: had.t3 ?? machine.t3,
  } satisfies SetupMachine;

  const isSaid = accounts !== undefined || has.t3 !== null;

  return (
    isSaid || added.length > 0 ? has : unsaid(has)
  ) satisfies SetupMachine;
};

const madeSchema = z.object({ id: z.string() });

/** A hub that lists `machines` and keeps setups in memory, by the rules of the one the page is made against. */
export const setupsHub = (machines: readonly Machine[]) => {
  putShelf("empty", { machines: new Map(), sets: [] });

  const asked = async (
    method: string,
    path: string,
    body?: SetupAsked | SetupEdit
  ) => {
    const answer = await setupsRoute(
      new Request("https://hub.example.com/api/setups", {
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { cookie: "devbox-data=empty" },
        method,
      }),
      path === "" ? [] : path.split("/"),
      machines.map(({ name }) => name)
    );

    if (!answer.ok) {
      throw new Error(`${answer.status}: ${await answer.text()}`);
    }

    return answer;
  };

  const kept = async (id: string) => {
    const answer = await requestSetups(async () => await asked("GET", ""));
    const setups = answer.ok ? answer.value.setups : [];

    return setups.find((setup) => setup.id === id);
  };

  return {
    kept: async (id: string) => {
      const setup = await kept(id);

      if (setup === undefined) {
        throw new Error("the hub keeps no such setup");
      }

      return setup satisfies Setup;
    },
    change: async (id: string, edit: SetupEdit) => {
      await asked("PUT", id, edit);
    },
    make: async (setup: SetupAsked) => {
      const answer = await asked("POST", "", setup);
      const { id } = madeSchema.parse(await answer.json());

      return id;
    },
  };
};
