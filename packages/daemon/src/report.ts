import { backupHere } from "@devbox/machine/backup.ts";
import { dotfilesHere } from "@devbox/machine/dotfiles-here.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Host } from "@devbox/machine/host.ts";
import { askT3, linksOf, tailnet } from "@devbox/machine/machines.ts";
import { rexHere } from "@devbox/machine/rex-client.ts";
import type { Seen } from "@devbox/machine/snapshot.ts";
import type { Storage } from "@devbox/machine/storage.ts";
import { osHere } from "@devbox/machine/system.ts";
import type {
  BackupSetup,
  Devbox,
  Doctor,
  DotfilesHere,
  OtherAgents,
  Run,
  SelfKind,
  SkillsHere,
  Users,
} from "@devbox/machine/vitals.ts";
import {
  keepable,
  MAX_ATTACHMENT_BYTES,
  storedBytes,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import type { WorkspaceHalf } from "@devbox/machine/wire.ts";
import { MAX_AGENT_LINE_BYTES, bytesOf } from "@devbox/machine/workspace.ts";
import { Effect, Option, Schema } from "effect";

import { fitAgents, otherAgentsHere } from "./agents/here.ts";
import { appsOf, probeApps } from "./apps.ts";
import { backupSetupHere, briefly } from "./backup-here.ts";
import { chosenHere, installedHere, settingUpHere } from "./chosen.ts";
import { fitStorage, STORAGE_BYTES } from "./clean.ts";
import type { CleanReader } from "./clean.ts";
import { runsHere } from "./runs.ts";
import { fitSkills, SKILLS_BYTES } from "./skills.ts";
import type { SkillsReader } from "./skills.ts";
import { fitT3, roomToName, t3Said } from "./t3-reader.ts";
import type { T3Reader, T3Said } from "./t3-reader.ts";
import { unitsHere } from "./units.ts";
import { fitUsers, usersHere } from "./users.ts";

export interface ReportOptions {
  readonly kind: SelfKind;
  readonly devbox: Devbox;
  /** Fingerprints of the hub keys this spoke trusts now, as a hub that leaves takes its key away. */
  readonly trusts: () => readonly string[];
  /** The directory whose disk the vitals measure. */
  readonly home: string;
  /** Where T3 Code answers on this machine. */
  readonly t3Host: string;
  readonly t3Port: number;
  /** The `t3` that lists this machine's links, or none to find one. */
  readonly t3: Option.Option<string>;
  readonly t3Reader: T3Reader;
  readonly cleanReader: CleanReader;
  readonly skillsReader: SkillsReader;
  /** What `t3os doctor` last found, as `doctorHere` keeps it. */
  readonly doctor: () => Option.Option<Doctor>;
}

/** What T3 Code's threads and accounts may take of a frame before the runs' last lines do. */
export const HALF_T3_BYTES = 20 * 1024;

const REPORT_T3_BYTES = 4 * 1024;

const HALF_USERS_BYTES = 8 * 1024;
const REPORT_USERS_BYTES = 2 * 1024;

const HALF_AGENTS_BYTES = 8 * 1024;
const REPORT_AGENTS_BYTES = 2 * 1024;

const SHARE = 1024;

const sharesOf = (most: number) =>
  Array.from({ length: most / SHARE + 1 }, (_, i) => most - i * SHARE);

const reportBytes = (json: string) =>
  Math.max(bytesOf(json), storedBytes(json));

const withoutOldest = (runs: readonly Run[], lines: number) => {
  let left = lines;

  return runs
    .toReversed()
    .map((run) => {
      const drop = Math.min(left, run.tail.length);
      left -= drop;

      return { ...run, tail: run.tail.slice(drop) };
    })
    .toReversed();
};

/**
 * The most of `runs` for which `fits` holds. The oldest lines of the oldest runs go first, then
 * the oldest runs.
 */
export const fitRuns = (
  runs: readonly Run[],
  fits: (kept: readonly Run[]) => boolean
) => {
  const lines = runs.reduce((sum, run) => sum + run.tail.length, 0);

  const dropped = Array.from({ length: lines + 1 }, (_, n) => n).find((n) =>
    fits(withoutOldest(runs, n))
  );

  if (dropped !== undefined) {
    return withoutOldest(runs, dropped);
  }

  const bare = withoutOldest(runs, lines);

  const count =
    Array.from({ length: runs.length }, (_, i) => runs.length - i).find((n) =>
      fits(bare.slice(0, n))
    ) ?? 0;

  return bare.slice(0, count);
};

interface Found {
  readonly backupSetup: BackupSetup;
  readonly doctor: Option.Option<Doctor>;
  readonly dotfiles: DotfilesHere | null | undefined;
  readonly otherAgents: OtherAgents | undefined;
  readonly runs: readonly Run[];
  readonly skills: SkillsHere;
  readonly storage: Option.Option<Storage>;
  readonly t3Seen: T3Said;
  readonly users: Users | null;
}

type Fitted = Pick<
  WorkspaceHalf,
  | "accounts"
  | "backupSetup"
  | "copying"
  | "doctor"
  | "dotfiles"
  | "otherAgents"
  | "runs"
  | "skills"
  | "storage"
  | "t3Work"
  | "users"
>;

interface Room {
  readonly t3BeforeRuns: number;
  readonly t3AfterRuns: number;
  readonly users: number;
  readonly agents: number;
  readonly sizeOf: (json: string) => number;
}

const inShort = (dotfiles: DotfilesHere) =>
  ({
    ...dotfiles,
    changed: [],
    more: dotfiles.more + dotfiles.changed.length,
    own: [],
  }) satisfies DotfilesHere;

const fitting = (
  {
    backupSetup,
    doctor,
    dotfiles,
    otherAgents,
    runs,
    skills,
    storage,
    t3Seen,
    users,
  }: Found,
  { agents, sizeOf, t3AfterRuns, t3BeforeRuns, users: usersBytes }: Room,
  fits: (some: Fitted) => boolean
) => {
  const found = Option.match(doctor, {
    onNone: () => ({}),
    onSome: (each) => ({ doctor: each }),
  });

  const least = { ...fitT3(t3Seen, 0, sizeOf), runs: [] };

  const hasRoom = (some: Partial<Fitted>) => fits({ ...some, ...least });

  const backedUp = [backupSetup, briefly(backupSetup)]
    .map((each) => ({ backupSetup: each }))
    .find((some) => hasRoom(some));

  const checked = hasRoom({ ...backedUp, ...found })
    ? { ...backedUp, ...found }
    : (backedUp ?? {});

  const said = (dotfiles ? [dotfiles, inShort(dotfiles)] : [dotfiles])
    .filter((each) => each !== undefined)
    .map((each) => ({ ...checked, dotfiles: each }))
    .find((some) => hasRoom(some));

  const withDotfiles = said ?? checked;

  const withSkills =
    [SKILLS_BYTES, 0]
      .map((most) => ({
        ...withDotfiles,
        skills: fitSkills(skills, most, sizeOf),
      }))
      .find((some) => hasRoom(some)) ?? withDotfiles;

  const told =
    Option.toArray(storage)
      .map((each) => ({
        ...withSkills,
        storage: fitStorage(each, STORAGE_BYTES, sizeOf),
      }))
      .find((some) => hasRoom(some)) ?? withSkills;

  const withUsers =
    sharesOf(usersBytes)
      .flatMap((each) =>
        users === null ? [] : Option.toArray(fitUsers(users, each, sizeOf))
      )
      .map((each) => ({ ...told, users: each }))
      .find((some) => hasRoom(some)) ?? told;

  const withAgents = (some: Fitted, shares: readonly number[]) =>
    otherAgents === undefined
      ? some
      : (shares
          .map((each) => ({
            ...some,
            otherAgents: fitAgents(otherAgents, each, sizeOf),
          }))
          .find(fits) ?? some);

  const known = withAgents({ ...withUsers, ...least }, sharesOf(agents));

  const taking = (t3Bytes: number, kept: readonly Run[]) =>
    ({
      ...known,
      ...fitT3(t3Seen, t3Bytes, sizeOf),
      runs: kept,
    }) satisfies Fitted;

  const shares = sharesOf(t3AfterRuns);

  const bare = runs.map((run) => ({ ...run, tail: [] }));

  const beforeRuns = Math.min(
    2 * t3BeforeRuns,
    Math.max(t3BeforeRuns, roomToName(t3Seen, sizeOf) + SHARE)
  );

  const sure =
    shares.find((each) => each <= beforeRuns && fits(taking(each, bare))) ?? 0;

  const kept = fitRuns(runs, (some) => fits(taking(sure, some)));

  const whole = taking(
    shares.find((each) => each > sure && fits(taking(each, kept))) ?? sure,
    kept
  );

  const isShort =
    (whole.otherAgents?.agents.length ?? 0) < (otherAgents?.agents.length ?? 0);

  return isShort
    ? withAgents(
        whole,
        shares.filter((each) => each > agents)
      )
    : whole;
};

/** This machine and its peers on the tailnet, as a report carries them, or null off the tailnet. */
export const rosterOf = (seen: readonly Seen[]) => {
  const self = seen.find((s) => s.here)?.tailscale;

  if (self === undefined || self === null) {
    return null;
  }

  return {
    self,
    peers: seen.flatMap(({ here, name, tailscale }) =>
      here || tailscale === null ? [] : [{ name, ...tailscale }]
    ),
  };
};

/** What the workspace half is read with: the devbox that sends it, and where T3 Code answers. */
export type HalfOptions = Pick<
  ReportOptions,
  | "cleanReader"
  | "devbox"
  | "doctor"
  | "home"
  | "skillsReader"
  | "t3Host"
  | "t3Port"
  | "t3"
  | "t3Reader"
>;

const workspaceRead = (options: HalfOptions) =>
  Effect.gen(function* () {
    const { cleanReader, home, skillsReader, t3Reader } = options;
    const askRex = yield* Effect.cached(rexHere(home));

    const [
      nodes,
      links,
      rexSeen,
      probed,
      chosen,
      installed,
      runs,
      settingUp,
      units,
      backup,
      t3Seen,
      os,
      users,
      backupSetup,
      dotfiles,
      otherAgents,
      cleaning,
      skills,
    ] = yield* Effect.all(
      [
        tailnet,
        linksOf(options.t3, options.home),
        askRex,
        probeApps(options.home),
        chosenHere(options.home),
        installedHere(options.home),
        runsHere(options.home),
        settingUpHere(options.home),
        unitsHere,
        backupHere(options.home),
        t3Said(options.t3Reader, options.home),
        osHere,
        usersHere(options.home),
        backupSetupHere(options.home),
        dotfilesHere(options.home),
        otherAgentsHere({ home, t3Reader, rex: askRex }),
        cleanReader.now(home),
        skillsReader.now(home),
      ],
      { concurrency: 18 }
    );

    const rex = rexSeen?.rex ?? null;

    const roster = Option.getOrNull(Option.map(nodes, rosterOf));

    const said = yield* askT3(
      options.t3Host,
      options.t3Port,
      roster === null ? options.t3Host : roster.self.dns || roster.self.ip
    );

    const half = {
      links,
      rex,
      chosen,
      installed,
      settingUp,
      units,
      apps: appsOf(probed, rex),
      devbox: options.devbox,
      t3: Option.match(said, { onNone: () => null, onSome: (s) => s.t3 }),
      platform: Option.match(said, {
        onNone: () => null,
        onSome: (s) => s.platform,
      }),
    };

    const backedUp = backup === undefined ? half : { ...half, backup };

    return {
      roster,
      runs,
      t3Seen,
      users,
      backupSetup,
      dotfiles,
      otherAgents,
      skills,
      storage: Option.map(cleaning, (now) => now.storage),
      half: os === null ? backedUp : { ...backedUp, os },
      doctor: options.doctor(),
    };
  });

const encodeReport = Schema.encodeSync(Report);

/**
 * What this machine tells the hub each minute, as the frame it sends, with how long the hub took
 * to answer the last report it answered. A report that is too long for its tailnet's devices alone is
 * measured without them, since the hub keeps those apart.
 */
export const reportHere = (options: ReportOptions, hubMs: number | null) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const [vitals, { roster, half, ...seen }] = yield* Effect.all(
      [host.vitals(options.home), workspaceRead(options)],
      { concurrency: 2 }
    );

    const report = {
      ...half,
      hubMs,
      vitals,
      name: host.hostname,
      kind: options.kind,
      trusts: options.trusts(),
      tailnet: roster,
      runs: [],
    } satisfies Report;

    const measured = keepable(encodeReport(report))
      ? report
      : { ...report, tailnet: null };

    const fitted = fitting(
      seen,
      {
        agents: REPORT_AGENTS_BYTES,
        sizeOf: reportBytes,
        t3AfterRuns: MAX_ATTACHMENT_BYTES,
        t3BeforeRuns: REPORT_T3_BYTES,
        users: REPORT_USERS_BYTES,
      },
      (some) => keepable(encodeReport({ ...measured, ...some }))
    );

    return encodeReport({ ...report, ...fitted });
  });

const encodeHalf = (workspace: WorkspaceHalf) =>
  Schema.encodeSync(WorkspaceFrame)({ kind: "workspace", workspace });

/**
 * The workspace's half as the line the agent sends devboxd, or none when it does not fit
 * `MAX_AGENT_LINE_BYTES` even without its runs, T3 Code's threads, its users, its dotfiles, its
 * skills, what can be cleared, what `t3os doctor` found and how its backups are set up.
 */
export const halfHere = (options: HalfOptions) =>
  Effect.map(workspaceRead(options), ({ half, ...seen }) => {
    const fits = (some: Fitted) =>
      bytesOf(encodeHalf({ ...half, ...some })) <= MAX_AGENT_LINE_BYTES;

    const fitted = fitting(
      seen,
      {
        agents: HALF_AGENTS_BYTES,
        sizeOf: bytesOf,
        t3AfterRuns: MAX_AGENT_LINE_BYTES,
        t3BeforeRuns: HALF_T3_BYTES,
        users: HALF_USERS_BYTES,
      },
      fits
    );

    return fits(fitted)
      ? Option.some(encodeHalf({ ...half, ...fitted }))
      : Option.none<string>();
  });
