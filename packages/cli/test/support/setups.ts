import { accountOf } from "@devbox/machine/setup.ts";
import type {
  AccountHere,
  MachineHere,
  Setup,
  SetupItem,
  SetupKeep,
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

/** An account someone is signed in to, which has the number `sameAs` or nothing that tells it apart. */
export const account = (id: string, sameAs?: number, name = id) =>
  ({
    id,
    name,
    sameAs,
    driver: "claudeAgent",
    signedIn: true,
  }) satisfies AccountHere;

type Chosen = NonNullable<MachineHere["chosen"]>;

/** `machine` while T3 Code there has not said which accounts it has. */
export const unsaid = <
  Told extends Pick<MachineHere, "name"> & { readonly accounts?: unknown },
>({
  accounts: _,
  ...machine
}: Told) => machine;

/** A machine that is on and has all it chose. */
export const machineHere = (
  name: string,
  {
    agents = [],
    apps = [],
    skillRefs = [],
    tools = [],
    ...rest
  }: Partial<Chosen & Omit<MachineHere, "apps" | "chosen" | "name">> = {}
) =>
  ({
    kind: "computer",
    t3: {},
    apps: apps.map((id) => ({ id })),
    chosen: { agents, apps, tools, skillRefs, skills: null },
    installed: { agents, tools },
    accounts: [],
    copying: { off: [], unlisted: 0 },
    runs: [],
    ...rest,
    name,
  }) satisfies MachineHere;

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

/** `machine` once it took `things`, as `copy` adds them: an account signed out, and nothing off. */
export const given = (machine: MachineHere, things: readonly ThingId[]) => {
  const ids = (kind: ThingKind) =>
    things.flatMap((each) => (each.kind === kind ? [each.id] : []));

  const { chosen, installed } = machine;
  const apps = ids("app");

  return {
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
    runs: [],
    accounts: [
      ...(machine.accounts ?? []),
      ...ids("account").map((each) => {
        const { driver, id } = accountOf(each);

        return { id, driver, name: id, signedIn: false };
      }),
    ],
  } satisfies MachineHere;
};
