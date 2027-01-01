// WARNING: the hub's page bundles this file, and the packages of the CLI are not installed there, so it imports nothing. The page and the hub judge a setup by it alike.

export const MAX_SETUP_ACCOUNTS = 64;

export const MAX_SETUP_SKILLS = 100;

export const MAX_SETUP_MACHINES = 50;

/** The most "only here" and "not here" one setup keeps. */
export const MAX_SETUP_KEEPS = 1000;

/** How many changes of a setup the hub keeps. */
export const MAX_SETUP_CHANGES = 200;

/** The most bytes of a request that makes or changes a setup. */
export const MAX_SETUP_BYTES = 128 * 1024;

export const THING_KINDS = [
  "agent",
  "app",
  "tool",
  "skill",
  "account",
] as const;

export type ThingKind = (typeof THING_KINDS)[number];

/**
 * What names a thing. The id of a skill is its whole ref, `owner/repo` or `owner/repo@skill`, and the
 * id of an account is `driver:id`, such as `claudeAgent:work`.
 */
export interface ThingId {
  readonly kind: ThingKind;
  readonly id: string;
}

/** A thing as a page shows it. `about` is the colour of an account, and null for every other. */
export interface Thing extends ThingId {
  readonly name: string;
  readonly about: string | null;
}

interface Said {
  /** When, as an ISO time. */
  readonly at: string;
  /** The login of who did it. */
  readonly by: string;
}

/** A thing in the list of a setup. One that is `out` was taken off the list, and is remembered. */
export interface SetupItem extends Thing, Said {
  readonly state: "in" | "out";
}

/** `has` keeps a thing on one machine only, and `not` keeps one machine without it. */
export type Want = "has" | "not";

export interface KeepAsked extends ThingId {
  readonly machine: string;
  readonly want: Want;
}

export interface SetupKeep extends KeepAsked, Said {}

/** The most presses that wait for one machine. */
export const MAX_SETUP_WAITS = 20;

/** How long a hub tries to give a machine what a person pressed for. */
export const SETUP_WAIT_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * How what a person pressed for goes on: it waits for its machine, a request for some of it is on its
 * way, two tries changed nothing, what is left has T3 Code restart, or who pressed is no owner any
 * more. The last three stay as they are until somebody presses again.
 */
export const WAIT_STATES = [
  "waits",
  "going",
  "stopped",
  "needs-restart",
  "no-owner",
] as const;

export type WaitState = (typeof WAIT_STATES)[number];

/** What a person pressed for and a machine does not have yet. */
export interface SetupWait extends Said {
  readonly id: string;
  readonly machine: string;
  readonly things: readonly ThingId[];
  readonly until: string;
  /** How many tries in a row changed nothing. */
  readonly tries: number;
  /** The machine's own words when it said no, or null. */
  readonly trouble: string | null;
  readonly state: WaitState;
}

export interface SetupMachine extends Said {
  readonly name: string;
}

/** The newest version of the files of a setup, as `GET /api/dotfiles` shows it. */
export interface SetupFiles {
  readonly n: number;
  readonly hash: string;
  readonly by: string;
  readonly at: string;
  readonly what: string;
  readonly files: number;
  readonly bytes: number;
}

export interface Setup {
  readonly id: string;
  readonly name: string;
  readonly things: readonly SetupItem[];
  readonly keeps: readonly SetupKeep[];
  /** The machines that share it, the first to join first. */
  readonly machines: readonly SetupMachine[];
  readonly waits: readonly SetupWait[];
  /** Null while it has no files. */
  readonly files: SetupFiles | null;
}

/** What `GET /api/setups` answers. */
export interface SetupsAnswer {
  readonly setups: readonly Setup[];
}

/**
 * A thing as a request names it. Only an account brings a name, and a colour or none. The hub knows the
 * names of the others.
 */
export interface ThingAsked extends ThingId {
  readonly name?: string;
  readonly about?: string | null;
}

/** What `POST /api/setups` takes. */
export interface SetupAsked {
  readonly name: string;
  readonly machines: readonly string[];
  readonly things: readonly ThingAsked[];
  readonly keeps: readonly KeepAsked[];
}

/** What `PUT /api/setups/<id>` takes: only what changes, so two owners at once both hold. */
export interface SetupEdit {
  readonly add?: readonly ThingAsked[];
  readonly drop?: readonly ThingId[];
  /** `want: null` takes an "only here" or a "not here" back. */
  readonly keep?: readonly (Omit<KeepAsked, "want"> & {
    readonly want: Want | null;
  })[];
  readonly join?: readonly string[];
  readonly leave?: readonly string[];
  readonly name?: string;
}

/** What `POST /api/setups/<id>/give` takes. */
export interface GiveAsked {
  readonly machines: readonly string[];
  /** Exactly what the person saw. A machine gets no other thing by it, whatever the setup holds later. */
  readonly things: readonly ThingId[];
  /**
   * Whether the person agreed that T3 Code restarts on a machine that gets it now. A machine that gets
   * it later is asked not to, whatever this says.
   */
  readonly restart: boolean;
}

/** What `POST /api/setups/<id>/give` answers, each machine in one of the lists. */
export interface GiveAnswer {
  /** The machines that took a first request, with its run where they named one. */
  readonly started: readonly {
    readonly machine: string;
    readonly run: string | null;
  }[];
  readonly waits: readonly {
    readonly machine: string;
    readonly wait: string;
  }[];
  readonly refused: readonly {
    readonly machine: string;
    readonly why: string;
  }[];
}

/** One line of the log of a setup: what a request changed, without what was so already. */
export interface SetupChange extends Said {
  readonly id: string;
  readonly what: Omit<SetupEdit, "add"> & {
    readonly add?: readonly Thing[];
    /** A machine that joined the hub again under another name, and what it is called now. */
    readonly renamed?: { readonly from: string; readonly to: string };
    /** True on the line that made the setup, and false on the one that stopped it. */
    readonly shares?: boolean;
  };
  /** The machines that joined, left, or keep something for themselves. */
  readonly machines: readonly string[];
}

/** What `GET /api/setups/<id>/changes` answers, the newest first. */
export interface SetupChangesAnswer {
  readonly changes: readonly SetupChange[];
  /** What to send as `before` for the ones that came earlier, or null when these are all. */
  readonly before: string | null;
}

/** An account as a machine reports it, and as its hub gives it to a page. */
export interface AccountHere {
  readonly id: string;
  readonly driver: string;
  readonly name: string;
  readonly color?: string | undefined;
  readonly signedIn: boolean | null;
  /**
   * Accounts with one number are one account, and accounts with two are two, whatever their ids and
   * names say. The number means nothing outside the answer it came in. Absent where nobody can tell.
   */
  readonly sameAs?: number | undefined;
}

/** A skill in the folder of a machine, by its list. */
export interface SkillThere {
  readonly name: string;
  /** The repo it came from, as `owner/repo`, or null where no machine can fetch it from there. */
  readonly source: string | null;
  /** Why no agent there can read it, or null where one can. */
  readonly broken: string | null;
  /** A hash of each text it has there. */
  readonly hashes?: readonly string[] | undefined;
}

/** What the skills folder of a machine holds now. */
export interface FolderHere {
  /** False where the machine cannot say where any skill is from, so a null source says nothing. */
  readonly knowsSources: boolean;
  /** How many skills come after the last of `skills`, which the list has no room for. */
  readonly left: number;
  /** How many folders devbox may not read there, any of which may hold a skill that is not listed. */
  readonly unread: number;
  /** By name, each name once. */
  readonly skills: readonly SkillThere[];
}

/** What a setup is judged by of a machine that a hub lists, as the hub and its page both have it. */
export interface MachineHere {
  readonly name: string;
  readonly kind: string;
  readonly t3: object | null;
  readonly apps: readonly { readonly id: string }[];
  readonly chosen: {
    readonly agents: readonly string[];
    readonly apps: readonly string[];
    readonly tools: readonly string[];
    readonly skills: readonly string[] | null;
    readonly skillRefs?: readonly string[] | undefined;
    /** True from a devbox that takes a tool outside its own list. */
    readonly anyTool?: boolean | undefined;
  } | null;
  readonly installed: {
    readonly agents: readonly string[];
    readonly tools: readonly string[] | null;
  } | null;
  readonly accounts?: readonly AccountHere[] | undefined;
  readonly copying?:
    | {
        readonly off: readonly string[];
        readonly unlisted: number;
        readonly rest?: readonly AccountHere[] | undefined;
      }
    | undefined;
  readonly runs:
    | readonly {
        readonly id: string;
        readonly status: string;
        readonly what: string;
      }[]
    | null;
  readonly settingUp?: boolean | undefined;
  /**
   * What its skills folder holds now. Null or absent where nobody can tell, and then the machine does
   * not say of any skill whether it has it, whatever was chosen for it.
   */
  readonly folder?: FolderHere | null | undefined;
}

/**
 * devbox has no build of it for a Mac, another account has its id there, another skill has its name
 * there, which fetching it would write over, it is an account and the machine has no T3 Code to keep
 * it in, nor gets one from the list, or it is a tool that the devbox there is too old to take.
 */
export type WhyCannot =
  | "another-account"
  | "another-skill"
  | "no-mac-build"
  | "no-t3"
  | "old-devbox";

/** How one thing stands on one machine. */
export type Stand =
  | {
      readonly answer: "has";
      /** The id it has there, where that is another one, as an account may have. */
      readonly as: string | null;
      /** Whether its person turned it off in T3 Code there. */
      readonly isOff: boolean;
    }
  | { readonly answer: "sign-in" }
  | { readonly answer: "waits"; readonly wait: SetupWait }
  | { readonly answer: "on-its-way" }
  | { readonly answer: "missing" }
  | {
      readonly answer: "only-here" | "not-here";
      readonly keep: SetupKeep;
      /** Whether the machine has it, or null where it does not say. */
      readonly isThere: boolean | null;
    }
  | {
      readonly answer: "cannot";
      readonly why: WhyCannot;
    }
  | {
      /** The machine has it, and the list does not. */
      readonly answer: "found";
      /** Whether it was in the list once, so it is still there and not new. */
      readonly wasIn: boolean;
    };

export type Answer = Stand["answer"];

/** A thing on a machine. The stand is null where the machine does not say, as one that is off. */
export interface Standing {
  readonly thing: Thing;
  readonly stand: Stand | null;
}

export interface MachineStandings {
  readonly machine: string;
  readonly standings: readonly Standing[];
}

const LINUX_ONLY: ReadonlySet<string> = new Set(["rex", "orca"]);

/** The tools that every devbox takes. A test keeps them equal to `TOOL_IDS`. */
export const OWN_TOOLS: ReadonlySet<string> = new Set([
  "node",
  "python",
  "uv",
  "go",
  "rust",
  "deno",
  "pnpm",
  "java",
  "zig",
  "terraform",
  "kubectl",
]);

const SHARED_DRIVERS: ReadonlySet<string> = new Set(["claudeAgent", "codex"]);

const isBuiltIn = (id: string) => /^[a-zA-Z]+$/u.test(id);

const isProposed = (name: string) =>
  /^(?:Claude|Codex)(?: \d{1,4})?$/u.test(name);

const isSame = (a: string, b: string) =>
  a === b || (a.length === b.length && a.toLowerCase() === b.toLowerCase());

/** Whether two ids name one thing. */
export const isSameThing = (a: ThingId, b: ThingId) =>
  a.kind === b.kind && isSame(a.id, b.id);

/** The id an account has in a setup. */
export const accountThingId = ({
  driver,
  id,
}: Pick<AccountHere, "driver" | "id">) => `${driver}:${id}`;

/** The driver and the id of the account that `accountThingId` wrote. */
export const accountOf = (thingId: string) => {
  const at = thingId.indexOf(":");

  return { driver: thingId.slice(0, at), id: thingId.slice(at + 1) };
};

const keyFor = ({ id, kind }: ThingId) => `${kind}/${id}`.toLowerCase();

const byKey = <Value extends ThingId>(things: readonly Value[]) =>
  new Map(things.toReversed().map((thing) => [keyFor(thing), thing]));

const onceFor = <Key extends object, Value>(work: (key: Key) => Value) => {
  const done = new WeakMap<Key, { readonly value: Value }>();

  return (key: Key) => {
    const before = done.get(key);

    if (before !== undefined) {
      return before.value;
    }

    const value = work(key);

    done.set(key, { value });

    return value;
  };
};

const coveredBy = (refs: readonly string[]) => {
  const known = new Set(refs.map((ref) => ref.toLowerCase()));

  return (ref: string) => {
    const asked = ref.toLowerCase();
    const [repo = ""] = asked.split("@");

    return known.has(asked) || known.has(repo);
  };
};

const chosenSkills = ({ chosen }: MachineHere) =>
  (chosen?.skillRefs ?? chosen?.skills ?? []).filter((ref) =>
    ref.includes("/")
  );

const choiceOf = onceFor((machine: MachineHere) =>
  coveredBy(chosenSkills(machine))
);

const isFrom = ({ broken, source }: SkillThere, repo: string) =>
  broken === null && source !== null && isSame(source, repo);

const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/u;

const inFolder = (machine: MachineHere, { skills }: FolderHere) => {
  const whole = chosenSkills(machine).filter(
    (ref) => !ref.includes("@") && skills.some((skill) => isFrom(skill, ref))
  );

  const single = skills.flatMap(({ broken, name, source }) =>
    broken === null && source !== null && SKILL_NAME.test(name)
      ? [`${source}@${name}`]
      : []
  );

  const isInWhole = coveredBy(whole);

  return [...whole, ...single.filter((ref) => !isInWhole(ref))];
};

const T3 = { kind: "app", id: "t3" } satisfies ThingId;

const saysNoT3 = ({ chosen, t3 }: MachineHere) =>
  t3 === null && chosen?.apps.includes(T3.id) === false;

const accountsOn = (machine: MachineHere) => {
  const { accounts = saysNoT3(machine) ? [] : null, copying } = machine;

  return accounts === null ? null : [...accounts, ...(copying?.rest ?? [])];
};

const isMissingSome = ({ copying }: MachineHere) =>
  (copying?.unlisted ?? 0) > (copying?.rest?.length ?? 0);

const newestRun = ({ runs }: MachineHere) =>
  runs?.toSorted((a, b) => (a.id < b.id ? 1 : -1)).at(0);

const isCopying = (machine: MachineHere) => {
  const newest = newestRun(machine);

  return newest?.status === "running" && newest.what === "copy";
};

const isBusy = (machine: MachineHere) => {
  const newest = newestRun(machine);

  return (
    machine.settingUp === true ||
    (newest?.status === "running" && newest.what !== "install")
  );
};

/**
 * Whether `devbox up` restarts T3 Code on `machine` to give it `thing`, which ends the agent sessions
 * open there: for an agent it installs, since T3 Code looks for agents as it starts, and for Board,
 * whose address its agents are given.
 */
export const restartsT3 = (
  {
    chosen,
    installed,
    t3,
  }: {
    readonly t3: object | null;
    readonly chosen: { readonly apps: readonly string[] } | null;
    readonly installed: { readonly agents: readonly string[] } | null;
  },
  { id, kind }: ThingId
) => {
  if (t3 === null || chosen?.apps.includes(T3.id) !== true) {
    return false;
  }

  return kind === "agent"
    ? installed?.agents.includes(id) !== true
    : kind === "app" && id === "board";
};

const HAS = { answer: "has", as: null, isOff: false } satisfies Stand;
const MISSING = { answer: "missing" } satisfies Stand;
const ON_ITS_WAY = { answer: "on-its-way" } satisfies Stand;

const lacking = (machine: MachineHere, isChosen: boolean) =>
  (isChosen ? isBusy(machine) : isCopying(machine)) ? ON_ITS_WAY : MISSING;

const listed = (
  machine: MachineHere,
  id: string,
  chosen: readonly string[],
  installed: readonly string[] | null
) => {
  const isChosen = chosen.includes(id);

  return isChosen && installed?.includes(id) !== false
    ? HAS
    : lacking(machine, isChosen);
};

const toolStand = (
  machine: MachineHere,
  id: string,
  { anyTool, tools }: NonNullable<MachineHere["chosen"]>
) => {
  const stand = listed(machine, id, tools, machine.installed?.tools ?? null);

  return stand.answer === "missing" && anyTool !== true && !OWN_TOOLS.has(id)
    ? ({ answer: "cannot", why: "old-devbox" } satisfies Stand)
    : stand;
};

const appStand = (
  machine: MachineHere,
  id: string,
  chosen: readonly string[]
) => {
  const isChosen = chosen.includes(id);

  const isThere =
    id === "t3"
      ? machine.t3 !== null
      : isChosen && machine.apps.some((app) => app.id === id);

  if (isThere) {
    return HAS;
  }

  return machine.kind === "mac" && LINUX_ONLY.has(id)
    ? ({ answer: "cannot", why: "no-mac-build" } satisfies Stand)
    : lacking(machine, isChosen);
};

const wholeStand = (
  { knowsSources, left, skills, unread }: FolderHere,
  repo: string,
  lacks: Stand
) => {
  if (skills.some((skill) => isFrom(skill, repo))) {
    return HAS;
  }

  return knowsSources && left === 0 && unread === 0 ? lacks : null;
};

const isUnlisted = ({ left, skills, unread }: FolderHere, name: string) =>
  unread > 0 || (left > 0 && name > (skills.at(-1)?.name ?? ""));

/** The skills of a folder by their names. */
export const skillsNamed = onceFor(
  ({ skills }: FolderHere) =>
    new Map(skills.map((skill) => [skill.name, skill]))
);

const skillStand = (machine: MachineHere, ref: string) => {
  const { folder } = machine;

  if (folder === null || folder === undefined) {
    return null;
  }

  const [repo = "", name] = ref.split("@");
  const lacks = lacking(machine, choiceOf(machine)(ref));

  if (name === undefined) {
    return wholeStand(folder, repo, lacks);
  }

  const there = skillsNamed(folder).get(name);

  if (there === undefined) {
    return isUnlisted(folder, name) ? null : lacks;
  }

  if (isFrom(there, repo)) {
    return HAS;
  }

  if (!folder.knowsSources) {
    return null;
  }

  return there.source !== null && isSame(there.source, repo)
    ? lacks
    : ({ answer: "cannot", why: "another-skill" } satisfies Stand);
};

const isAnother = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined && a !== b;

const accountStand = (
  machine: MachineHere,
  thingId: string,
  number: number | undefined
) => {
  const accounts = accountsOn(machine);

  if (accounts === null) {
    return null;
  }

  const { driver, id } = accountOf(thingId);
  const byId = accounts.find((account) => isSame(account.id, id));

  const isIt =
    number !== undefined && byId?.sameAs !== number
      ? accounts.find(({ sameAs }) => sameAs === number)
      : byId;

  const found = isIt ?? (isAnother(byId?.sameAs, number) ? undefined : byId);

  if (found?.driver === driver) {
    return found.signedIn === false
      ? ({ answer: "sign-in" } satisfies Stand)
      : ({ ...HAS, as: found.id === id ? null : found.id } satisfies Stand);
  }

  if (byId !== undefined) {
    return { answer: "cannot", why: "another-account" } satisfies Stand;
  }

  if (machine.copying?.off.some((off) => isSame(off, id)) === true) {
    return { ...HAS, isOff: true } satisfies Stand;
  }

  return isMissingSome(machine) ? null : lacking(machine, false);
};

const reported = (
  machine: MachineHere | undefined,
  { id, kind }: ThingId,
  number: number | undefined
) => {
  if (machine === undefined) {
    return null;
  }

  const { chosen, installed } = machine;

  if (kind === "account") {
    return accountStand(machine, id, number);
  }

  if (kind === "skill") {
    return skillStand(machine, id);
  }

  if (chosen === null) {
    return null;
  }

  if (kind === "agent") {
    return listed(machine, id, chosen.agents, installed?.agents ?? null);
  }

  if (kind === "tool") {
    return toolStand(machine, id, chosen);
  }

  return appStand(machine, id, chosen.apps);
};

const isThere = (stand: Stand | null) =>
  stand === null ? null : ["has", "sign-in"].includes(stand.answer);

const plain = (kind: ThingKind, id: string) =>
  ({ kind, id, name: id, about: null }) satisfies Thing;

const accountThing = (account: AccountHere) =>
  ({
    kind: "account",
    id: accountThingId(account),
    name: account.name.trim() === "" ? account.id : account.name,
    about: account.color ?? null,
  }) satisfies Thing;

const skillsOn = (machine: MachineHere) => {
  const { folder } = machine;

  return folder === null || folder === undefined
    ? []
    : inFolder(machine, folder);
};

const thingsOn = onceFor((machine: MachineHere) => {
  const { apps = [], agents = [], tools = [] } = machine.chosen ?? {};

  const has = (thing: Thing) =>
    isThere(reported(machine, thing, undefined)) === true;

  return [
    ...agents.map((id) => plain("agent", id)),
    ...new Set(machine.t3 === null ? apps : ["t3", ...apps])
      .values()
      .map((id) => plain("app", id)),
    ...tools.map((id) => plain("tool", id)),
    ...skillsOn(machine).map((id) => plain("skill", id)),
    ...(accountsOn(machine) ?? [])
      .filter(({ driver, id }) => SHARED_DRIVERS.has(driver) && !isBuiltIn(id))
      .map(accountThing),
  ].filter((thing) => thing.kind === "skill" || has(thing));
});

const numberOn = (machine: MachineHere, { id, kind }: ThingId) => {
  if (kind !== "account") {
    return;
  }

  const wanted = accountOf(id);

  return accountsOn(machine)?.find(
    (each) => isSame(each.id, wanted.id) && isSame(each.driver, wanted.driver)
  )?.sameAs;
};

const mostOf = (numbers: readonly number[]) => {
  const count = (number: number) =>
    numbers.filter((other) => other === number).length;

  return numbers.toSorted((a, b) => count(b) - count(a)).at(0);
};

interface Judging {
  readonly setup: Setup;
  readonly byName: ReadonlyMap<string, MachineHere>;
  readonly keeps: ReadonlyMap<string, SetupKeep>;
}

const keepKey = (machine: string, thing: ThingId) =>
  `${machine.toLowerCase()} ${keyFor(thing)}`;

const judgingBy = (setup: Setup, machines: readonly MachineHere[]) =>
  ({
    setup,
    byName: new Map(machines.map((each) => [each.name.toLowerCase(), each])),
    keeps: new Map(
      setup.keeps
        .toReversed()
        .map((keep) => [keepKey(keep.machine, keep), keep])
    ),
  }) satisfies Judging;

const keepOf = ({ keeps }: Judging, machine: string, thing: ThingId) =>
  keeps.get(keepKey(machine, thing));

const numberOf = (judging: Judging, thing: ThingId) =>
  mostOf(
    judging.setup.machines.flatMap(({ name }) => {
      const machine = judging.byName.get(name.toLowerCase());

      const number =
        machine === undefined || keepOf(judging, name, thing) !== undefined
          ? undefined
          : numberOn(machine, thing);

      return number === undefined ? [] : [number];
    })
  );

interface Listed {
  readonly thing: Thing;
  readonly number: number | undefined;
}

const isOneAccount = (a: ThingId, b: ThingId) =>
  a.kind === "account" &&
  b.kind === "account" &&
  isSame(accountOf(a.id).id, accountOf(b.id).id);

const keyOf = ({ id, kind }: ThingId) =>
  `${kind}/${(kind === "account" ? accountOf(id).id : id).toLowerCase()}`;

const holderOf = (list: readonly Listed[]) => {
  const keys = new Set(list.map(({ thing }) => keyOf(thing)));
  const numbers = new Set(list.map(({ number }) => number));

  const isSkillIn = coveredBy(
    list.flatMap(({ thing: { id, kind } }) => (kind === "skill" ? [id] : []))
  );

  return ({ number, thing }: Listed) =>
    thing.kind === "skill"
      ? isSkillIn(thing.id)
      : keys.has(keyOf(thing)) || (number !== undefined && numbers.has(number));
};

const waitOf = ({ setup }: Judging, machine: string, thing: ThingId) =>
  setup.waits.find(
    (wait) =>
      isSame(wait.machine, machine) &&
      wait.things.some((each) => isSameThing(each, thing))
  );

const getsT3 = (judging: Judging, machine: string) =>
  judging.setup.things.some(
    (item) => item.state === "in" && isSameThing(item, T3)
  ) && keepOf(judging, machine, T3) === undefined;

const reportedIn = (
  judging: Judging,
  name: string,
  thing: ThingId,
  number: number | undefined
) => {
  const machine = judging.byName.get(name.toLowerCase());
  const said = reported(machine, thing, number);

  const isWithoutT3 =
    machine !== undefined && saysNoT3(machine) && !getsT3(judging, name);

  const isLacked = said === null || said.answer === "missing";

  return thing.kind === "account" && isWithoutT3 && isLacked
    ? ({ answer: "cannot", why: "no-t3" } satisfies Stand)
    : said;
};

const standOf = (
  judging: Judging,
  machine: string,
  thing: ThingId,
  number: number | undefined
) => {
  const said = reportedIn(judging, machine, thing, number);
  const keep = keepOf(judging, machine, thing);

  if (keep !== undefined) {
    return {
      keep,
      answer: keep.want === "has" ? "only-here" : "not-here",
      isThere: isThere(said),
    } satisfies Stand;
  }

  const wait = waitOf(judging, machine, thing);

  return wait !== undefined && (said === null || said.answer === "missing")
    ? ({ answer: "waits", wait } satisfies Stand)
    : said;
};

/**
 * How each thing stands on each machine that shares `setup`: every thing of its list, then what a
 * machine keeps for itself, then what was found there. "Only here" and "not here" win over the list.
 */
export const standingsOf = (setup: Setup, machines: readonly MachineHere[]) => {
  const judging = judgingBy(setup, machines);

  const listedThings = setup.things
    .filter(({ state }) => state === "in")
    .map(
      (thing) => ({ thing, number: numberOf(judging, thing) }) satisfies Listed
    );

  const holds = holderOf(listedThings);
  const everIn = byKey(setup.things);
  const inList = new Set(listedThings.map(({ thing }) => keyFor(thing)));

  return setup.machines.map(({ name }) => {
    const machine = judging.byName.get(name.toLowerCase());
    const there = machine === undefined ? [] : thingsOn(machine);

    const kept = setup.keeps.filter(
      (keep) => isSame(keep.machine, name) && !inList.has(keyFor(keep))
    );

    const here = byKey(there);

    const named = (id: ThingId) =>
      here.get(keyFor(id)) ?? everIn.get(keyFor(id)) ?? plain(id.kind, id.id);

    const found = there.filter(
      (thing) =>
        machine !== undefined &&
        !holds({ thing, number: numberOn(machine, thing) }) &&
        keepOf(judging, name, thing) === undefined
    );

    const standings: readonly Standing[] = [
      ...listedThings.map(({ number, thing }) => ({
        thing,
        stand: standOf(judging, name, thing, number),
      })),
      ...kept.map((keep) => ({
        thing: named(keep),
        stand: standOf(judging, name, keep, undefined),
      })),
      ...found.map((thing) => ({
        thing,
        stand: {
          answer: "found" as const,
          wasIn: everIn.has(keyFor(thing)),
        },
      })),
    ];

    return { standings, machine: name } satisfies MachineStandings;
  });
};

/** What one press gives a machine: what is missing there, and nothing that is kept, waits or is found. */
export const missingOn = ({ standings }: MachineStandings) =>
  standings.flatMap(({ stand, thing }) =>
    stand?.answer === "missing" ? [thing] : []
  );

/**
 * Why a thing stays where it is: `another-account` where two accounts have one id, and `another-skill`
 * where two repos have a skill of one name, so no machine can have both, and `same-name` where only a
 * name that T3 Code proposed says that they are one. There a person can say that they are.
 */
export type WhyThere = "another-account" | "another-skill" | "same-name";

/** A thing on machines that are to share a setup, and where linking them leaves it. */
export interface LinkRow {
  readonly thing: Thing;
  /** The machines that have it, each with the id it has there. */
  readonly on: readonly { readonly machine: string; readonly id: string }[];
  /** Whether every machine gets it, or it stays on the ones in `on` alone. */
  readonly to: "all" | "there";
  readonly why: WhyThere | null;
}

interface Group extends Pick<LinkRow, "on" | "thing"> {
  readonly numbers: readonly (number | undefined)[];
}

const joins = ({ numbers, thing }: Group, other: Listed) => {
  const known = numbers.find((number) => number !== undefined);

  return known !== undefined && other.number !== undefined
    ? known === other.number
    : isSameThing(thing, other.thing);
};

const grouped = (machines: readonly MachineHere[]) => {
  const all = machines.flatMap((machine) =>
    thingsOn(machine).map((thing) => ({
      thing,
      machine: machine.name,
      number: numberOn(machine, thing),
    }))
  );

  const groups: Group[] = [];
  const places = new Map<string, number>();

  for (const each of [
    ...all.filter(({ number }) => number !== undefined),
    ...all.filter(({ number }) => number === undefined),
  ]) {
    const { machine, number, thing } = each;
    const key = keyFor(thing);

    const at =
      thing.kind === "account"
        ? groups.findIndex((group) => joins(group, each))
        : (places.get(key) ?? -1);

    const group = groups[at] ?? { thing, on: [], numbers: [] };
    const place = at === -1 ? groups.length : at;

    places.set(key, place);

    groups.splice(place, 1, {
      thing: group.thing,
      on: [...group.on, { machine, id: thing.id }],
      numbers: [...group.numbers, number],
    });
  }

  return groups.toSorted(
    (a, b) =>
      THING_KINDS.indexOf(a.thing.kind) - THING_KINDS.indexOf(b.thing.kind)
  );
};

/** Whether two skills have one name and come from two repos, so that no machine can have both. */
export const isOtherSkill = (a: ThingId, b: ThingId) => {
  const name = a.kind === "skill" ? a.id.split("@")[1] : undefined;

  return (
    name !== undefined &&
    b.kind === "skill" &&
    name === b.id.split("@")[1] &&
    !isSameThing(a, b)
  );
};

const manyNamed = (groups: readonly Group[]) => {
  const repos = new Map<string, number>();

  for (const { thing } of groups) {
    const name = thing.kind === "skill" ? thing.id.split("@")[1] : undefined;

    if (name !== undefined) {
      repos.set(name, (repos.get(name) ?? 0) + 1);
    }
  }

  return ({ id }: ThingId) => (repos.get(id.split("@")[1] ?? "") ?? 0) > 1;
};

const whyThere = (
  { numbers, on, thing }: Group,
  accounts: readonly Group[],
  isNamedTwice: (skill: ThingId) => boolean
) => {
  if (thing.kind === "skill") {
    return isNamedTwice(thing) ? ("another-skill" as const) : null;
  }

  if (thing.kind !== "account") {
    return null;
  }

  const isTaken = accounts.some(
    (other) =>
      other.thing !== thing &&
      other.on.some(({ id }) => isOneAccount({ id, kind: "account" }, thing))
  );

  if (isTaken) {
    return "another-account" as const;
  }

  return on.length > 1 && isProposed(thing.name) && numbers.includes(undefined)
    ? ("same-name" as const)
    : null;
};

/**
 * What `machines` have, one row for each thing, and whether a new setup of them holds it. Nothing
 * comes off a machine: what stays where it is becomes "only here" on each that has it.
 */
export const linkOf = (machines: readonly MachineHere[]) => {
  const groups = grouped(machines);
  const accounts = groups.filter(({ thing }) => thing.kind === "account");
  const isNamedTwice = manyNamed(groups);

  return groups.map((group) => {
    const why = whyThere(group, accounts, isNamedTwice);

    return {
      why,
      on: group.on,
      thing: group.thing,
      to: why === null ? "all" : "there",
    } satisfies LinkRow;
  });
};

/** The list and the "only here" of a new setup that `rows` make. */
export const linked = (rows: readonly LinkRow[]) =>
  ({
    keeps: rows.flatMap(({ on, thing: { kind }, to }) =>
      to === "all"
        ? []
        : on.map((where) => ({ ...where, kind, want: "has" as const }))
    ),
    things: rows.flatMap(({ thing, to }) => (to === "all" ? [thing] : [])),
  }) satisfies Pick<SetupAsked, "keeps" | "things">;

/**
 * The accounts of `machine` that go "only here" when it joins `setup`: only a name T3 Code proposed
 * says that they are the ones in the list.
 */
export const keptOnJoin = (
  setup: Setup,
  machine: MachineHere,
  machines: readonly MachineHere[]
) => {
  const judging = judgingBy(setup, machines);

  return setup.things.flatMap(({ id, kind, state }) => {
    const account = accountsOn(machine)?.find((each) =>
      isSameThing({ kind: "account", id: accountThingId(each) }, { id, kind })
    );

    const isKnown =
      account?.sameAs !== undefined &&
      numberOf(judging, { id, kind }) !== undefined;

    if (state === "out" || account === undefined || isKnown) {
      return [];
    }

    return isProposed(account.name)
      ? [{ id, kind, machine: machine.name, want: "has" } satisfies KeepAsked]
      : [];
  });
};
