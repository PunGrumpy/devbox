import { accountOf } from "@devbox/machine/setup.ts";
import type {
  AccountHere,
  FolderHere,
  MachineHere,
  Setup,
  SetupItem,
  SetupKeep,
  SetupWait,
  Thing,
  ThingId,
  ThingKind,
  Want,
} from "@devbox/machine/setup.ts";

const SAID = { at: "2026-12-29T08:00:00.000Z", by: "made-up-owner" };

export const thing = (kind: ThingKind, id: string, name = id) =>
  ({ kind, id, name, about: null }) satisfies Thing;

export const item = (
  kind: ThingKind,
  id: string,
  state: SetupItem["state"] = "in"
) => ({ ...thing(kind, id), ...SAID, state }) satisfies SetupItem;

export const keep = (machine: string, { id, kind }: ThingId, want: Want) =>
  ({ ...SAID, id, kind, machine, want }) satisfies SetupKeep;

/** What a person pressed for and `machine` does not have yet. */
export const waitOf = (
  machine: string,
  things: readonly ThingId[],
  rest: Partial<SetupWait> = {}
) =>
  ({
    ...SAID,
    id: "w1",
    until: "2027-01-12T08:00:00.000Z",
    tries: 0,
    trouble: null,
    state: "waits",
    ...rest,
    machine,
    things: things.map(({ id, kind }) => ({ id, kind })),
  }) satisfies SetupWait;

/** An account someone is signed in to, which has the number `sameAs` or nothing that tells it apart. */
export const account = (id: string, sameAs?: number, name = id) =>
  ({
    id,
    name,
    sameAs,
    driver: "claudeAgent",
    signedIn: true,
  }) satisfies AccountHere;

/** A skills folder that holds one skill for each of `refs`, and what else is said of it. */
export const folderOf = (
  refs: readonly string[],
  rest: Partial<FolderHere> = {}
) =>
  ({
    knowsSources: true,
    left: 0,
    skills: [
      ...new Map(
        refs.toReversed().map((ref) => {
          const [source = "", name = "review"] = ref.split("@");

          return [
            name,
            { name, broken: null, source: source.toLowerCase() },
          ] as const;
        })
      ).values(),
    ].toSorted((a, b) => (a.name < b.name ? -1 : 1)),
    unread: 0,
    ...rest,
  }) satisfies FolderHere;

type Chosen = NonNullable<MachineHere["chosen"]>;

/** What a machine says of T3 Code's accounts where T3 Code never ran: that it can sign in, and none. */
export const NEVER_RAN = {
  copying: { off: [], unlisted: 0, signsIn: true },
};

/** `machine` while T3 Code there has not said which accounts it has. */
export const unsaid = <
  Told extends Pick<MachineHere, "name"> & { readonly accounts?: unknown },
>({
  accounts: _,
  ...machine
}: Told) => machine;

/** A machine that is on and has all it chose, its skills in its folder. One without T3 Code never had it. */
export const machineHere = (
  name: string,
  {
    agents = [],
    apps = [],
    skillRefs = [],
    tools = [],
    ...rest
  }: Partial<Chosen & Omit<MachineHere, "apps" | "chosen" | "name">> = {}
) => {
  const machine = {
    kind: "computer",
    t3: {},
    apps: apps.map((id) => ({ id })),
    chosen: { agents, apps, tools, skillRefs, skills: null },
    installed: { agents, tools },
    folder: folderOf(skillRefs),
    ...NEVER_RAN,
    accounts: [],
    runs: [],
    ...rest,
    name,
  } satisfies MachineHere;

  const isNew = rest.t3 === null && !apps.includes("t3");

  return (
    isNew && rest.accounts === undefined ? unsaid(machine) : machine
  ) satisfies MachineHere;
};

/** What a hub lists of a machine that is off. */
export const offline = (name: string) =>
  ({
    name,
    kind: "computer",
    t3: null,
    apps: [],
    chosen: null,
    installed: null,
    runs: null,
  }) satisfies MachineHere;

export const setupOf = (
  machines: readonly string[],
  things: readonly SetupItem[],
  rest: Partial<Setup> = {}
) =>
  ({
    id: "0123456789ab",
    name: "Everyday",
    keeps: [],
    waits: [],
    files: null,
    ...rest,
    things,
    machines: machines.map((name) => ({ ...SAID, name })),
  }) satisfies Setup;

/** `folder` once `refs` were fetched into it, each in the place of a skill by its name. */
export const withFetched = (folder: FolderHere, refs: readonly string[]) => {
  const fetched = folderOf(refs).skills;
  const names = new Set(fetched.map(({ name }) => name));

  return {
    ...folder,
    skills: [
      ...folder.skills.filter(({ name }) => !names.has(name)),
      ...fetched,
    ].toSorted((a, b) => (a.name < b.name ? -1 : 1)),
  } satisfies FolderHere;
};

/** `machine` once it took `things`, as `copy` adds them: an account signed out, and nothing off. */
export const given = (machine: MachineHere, things: readonly ThingId[]) => {
  const ids = (kind: ThingKind) =>
    things.flatMap((each) => (each.kind === kind ? [each.id] : []));

  const { accounts, chosen, installed } = machine;
  const apps = ids("app");

  const added = ids("account").map((each) => {
    const { driver, id } = accountOf(each);

    return { id, driver, name: id, signedIn: false };
  });

  const has = {
    ...machine,
    t3: apps.includes("t3") ? {} : machine.t3,
    apps: [...machine.apps, ...apps.map((id) => ({ id }))],
    chosen: {
      agents: [...(chosen?.agents ?? []), ...ids("agent")],
      apps: [...(chosen?.apps ?? []), ...apps],
      tools: [...(chosen?.tools ?? []), ...ids("tool")],
      skills: null,
      skillRefs: [...(chosen?.skillRefs ?? []), ...ids("skill")],
    },
    installed: {
      agents: [...(installed?.agents ?? []), ...ids("agent")],
      tools: [...(installed?.tools ?? []), ...ids("tool")],
    },
    folder:
      machine.folder === null || machine.folder === undefined
        ? machine.folder
        : withFetched(machine.folder, ids("skill")),
    runs: [],
    accounts: [...(accounts ?? []), ...added],
  } satisfies MachineHere;

  const isSaid = accounts !== undefined || apps.includes("t3");

  return (isSaid || added.length > 0 ? has : unsaid(has)) satisfies MachineHere;
};
