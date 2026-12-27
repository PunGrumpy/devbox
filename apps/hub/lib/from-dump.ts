import { exactTime } from "@/lib/activity";
import {
  canRestore,
  DATABASE_VERSIONS,
  databasesOn,
  databaseStanding,
  isFromDump,
  nameProblem,
  unreadIn,
  USUAL_VERSION,
} from "@/lib/databases";
import type { DatabaseVersion, FleetDatabase } from "@/lib/databases";
import { allowedOps } from "@/lib/host";
import type { RootOp } from "@/lib/host";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { RestoreDraft } from "@/lib/route";

/** What a machine takes for the newest dump of a database, which it finds out itself. */
export const NEWEST_DUMP = "latest";

const NAME_LENGTH = 32;

/** A name for a restore of `from` that none of `there` has. */
export const freeName = (
  from: string,
  there: readonly Pick<FleetDatabase, "name">[]
) => {
  const taken = new Set(there.map(({ name }) => name));

  const nameAt = (turn: number) => {
    const end = turn === 1 ? "-restored" : `-restored-${turn}`;
    const start = from.slice(0, NAME_LENGTH - end.length).replace(/-$/u, "");

    return `${start}${end}`;
  };

  let turn = 1;

  while (taken.has(nameAt(turn))) {
    turn += 1;
  }

  return nameAt(turn);
};

/** The versions a dump of `version` can be read into: its own and the newer ones, or any where that is not known. */
export const versionsFrom = (version: string | undefined) => {
  const known = DATABASE_VERSIONS.find((each) => each === version);

  return known === undefined
    ? DATABASE_VERSIONS
    : DATABASE_VERSIONS.slice(DATABASE_VERSIONS.indexOf(known));
};

const versionIn = (
  versions: readonly DatabaseVersion[],
  asked: string | null | undefined
) =>
  versions.toSorted(
    (a, b) =>
      Number(b === asked) - Number(a === asked) ||
      Number(b === USUAL_VERSION) - Number(a === USUAL_VERSION)
  )[0] ?? USUAL_VERSION;

/** The databases among `there` with dumps this page can name, which a machine lists only of what it runs. */
export const sourcesIn = (there: readonly FleetDatabase[]) =>
  there.flatMap((database) => {
    const { backup, name, version } = database;
    const dumps = backup?.dumps ?? [];

    return canRestore(database) && dumps.length > 0
      ? [{ dumps, name, version }]
      : [];
  });

/**
 * What a machine's databases say of its backups. `unknown` is a machine with none: whether root set
 * backups up there shows only once something is asked.
 */
export const backupsOn = (there: readonly Pick<FleetDatabase, "backup">[]) => {
  if (there.some(({ backup }) => backup !== undefined && backup !== null)) {
    return "ready" as const;
  }

  if (there.some(({ backup }) => backup === null)) {
    return "none" as const;
  }

  return there.length === 0 ? ("unknown" as const) : ("old" as const);
};

/**
 * The ops among `ops` to name in a `devboxd enroll` for a machine that runs `there`. A devboxd from
 * before it backed databases up refuses the whole command over `backup-database`, so that one is
 * named only where the machine reports backups.
 */
export const opsToName = (
  there: readonly Pick<FleetDatabase, "backup">[],
  ops: readonly RootOp[]
) =>
  there.some(({ backup }) => backup !== undefined)
    ? ops
    : ops.filter((op) => op !== "backup-database");

/** Whether a machine may find a dump: one that runs no database is asked, since nothing says it cannot. */
export const mayHaveBackups = (
  there: readonly Pick<FleetDatabase, "backup">[]
) => {
  const stand = backupsOn(there);

  return stand === "ready" || stand === "unknown";
};

/**
 * Whether a restore can take the place of `database`: a restore itself that never worked, which
 * holds no data, on a machine that lets the hub remove it.
 */
export const canReplace = (
  database: FleetDatabase,
  allowed: ReadonlySet<RootOp>
) => {
  const { online, projects = [] } = database;

  if (!online || !allowed.has("remove-database")) {
    return false;
  }

  return (
    isFromDump(database) &&
    databaseStanding(database) === "failed" &&
    projects.length === 0
  );
};

/** What the person changed of a restore, each part null while it is as the form has it. */
export interface RestoreChoice {
  readonly dump: string | null;
  readonly from: string;
  readonly name: string | null;
  readonly version: DatabaseVersion | null;
}

interface Around {
  readonly allowed: ReadonlySet<RootOp>;
  /** What the form was opened with, or null when that was nothing. */
  readonly opened: RestoreDraft | null;
  /** The databases on the machine it runs on. */
  readonly there: readonly FleetDatabase[];
}

const SHORT_ID = 8;

const dumpsFor = ({ dump, from }: RestoreChoice, { opened, there }: Around) => {
  const source = sourcesIn(there).find(({ name }) => name === from);
  const dumps = source?.dumps ?? [];
  const asked = opened?.from === from ? (opened.dump ?? NEWEST_DUMP) : null;

  const isUnlisted =
    asked !== null &&
    asked !== NEWEST_DUMP &&
    dumps.every(({ id }) => id !== asked);

  const others = isUnlisted
    ? [{ id: asked, text: `The dump ${asked.slice(0, SHORT_ID)}` }]
    : [];

  const newest = { id: NEWEST_DUMP, text: "The newest" };

  const options = [
    ...others,
    ...(source === undefined
      ? [newest]
      : dumps.map(({ at, id }) => ({ id, text: exactTime(at) }))),
  ];

  const chosen =
    options.find(({ id }) => id === dump) ??
    options.find(({ id }) => id === asked) ??
    options[0] ??
    newest;

  return { options, source, dump: chosen.id };
};

/**
 * What the form restores, by what the person chose and what the machine holds: which dump, on which
 * version, under which name, and what is wrong with either name. The new one starts as the old one
 * where that is free, since its nightly dumps go on only under that. `replaces` is the failed
 * restore that has the new name, which goes first.
 */
export const restorePlan = (choice: RestoreChoice, around: Around) => {
  const { allowed, opened, there } = around;
  const { from } = choice;
  const { dump, options, source } = dumpsFor(choice, around);
  const versions = versionsFrom(source?.version);

  const kept = there.filter((each) => !canReplace(each, allowed));

  const usual =
    from === "" || kept.every(({ name }) => name !== from)
      ? from
      : freeName(from, there);

  const name = choice.name ?? opened?.name ?? usual;

  const isAsOpened = opened?.from === "" || opened?.from === from;

  return {
    dump,
    name,
    options,
    versions,
    fromProblem: nameProblem(from, []),
    isThere: kept.some((each) => each.name === from),
    nameProblem: nameProblem(name, kept),
    replaces: there.find((each) => each.name === name) ?? null,
    version: versionIn(
      versions,
      choice.version ?? opened?.version ?? source?.version
    ),
    without: isAsOpened ? (opened?.without ?? []) : [],
  };
};

const NOTHING_ALLOWED: ReadonlySet<RootOp> = new Set();

interface Restoring {
  choice: RestoreChoice;
  /** The machine it runs on, or null while none is chosen. */
  machine: Machine | null;
  onChoice: (choice: RestoreChoice) => void;
  /** The restore the form was opened with, or null when it was opened with none. */
  opened: RestoreDraft | null;
  /** The databases on the machine it runs on. */
  there: readonly FleetDatabase[];
}

/** What a restore makes, as the person changes it and as the machine it runs on allows. */
export const restoringOf = ({
  choice,
  machine,
  onChoice,
  opened,
  there,
}: Restoring) => {
  const allowed = machine === null ? NOTHING_ALLOWED : allowedOps(machine);

  return {
    choice,
    plan: restorePlan(choice, { allowed, opened, there }),
    change: (next: Partial<RestoreChoice>) => {
      onChoice({ ...choice, ...next });
    },
  };
};

/** When the dump `id` was made, where a database on `machine` still lists it, or null. */
export const dumpTime = (
  machines: readonly Machine[],
  machine: string,
  id: string
) => {
  const on = machineNamed(machines, machine);

  const dump = (databasesOn(on) ?? [])
    .flatMap(({ backup }) => backup?.dumps ?? [])
    .find((each) => each.id === id);

  return dump === undefined ? null : exactTime(dump.at);
};

/** How a restore of `database` again starts out: as it was made, but for the projects it cannot read. */
export const restoreAgain = (
  database: FleetDatabase,
  allowed: ReadonlySet<RootOp>
) => {
  const { from, last, name, version } = database;
  const left = [...new Set([...(from?.without ?? []), ...unreadIn(last)])];

  const draft: RestoreDraft = { version, from: from?.database ?? "" };

  if (from !== undefined && from !== null) {
    draft.dump = from.dump;
  }

  if (canReplace(database, allowed)) {
    draft.name = name;
  }

  if (left.length > 0) {
    draft.without = left;
  }

  return draft;
};

// WARNING: the hub words this, in packages/cli/src/hub/act.ts; test/from-dump.test.ts reads it there.
const NOT_SET_UP = / has no backups set up\. /u;

/** Whether a refusal says that root never set backups up on the machine. */
export const isNotSetUp = (refused: string | null) =>
  refused !== null && NOT_SET_UP.test(refused);

/** What the button of a restore says, by the projects it leaves out. */
export const restoreText = (without: readonly string[]) => {
  if (without.length === 0) {
    return "Restore";
  }

  return without.length === 1
    ? `Restore without ${without[0]}`
    : `Restore without ${without.length} projects`;
};

/** What a person chose of a restore, with null where they left what the page offers. */
export interface DumpDraft {
  readonly name: string | null;
  readonly version: DatabaseVersion | null;
}

export const NO_DUMP_DRAFT: DumpDraft = { name: null, version: null };
