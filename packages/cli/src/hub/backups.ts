import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";
import { workedAt } from "@devbox/machine/vitals.ts";
import type { Backup } from "@devbox/machine/vitals.ts";

import { SAMPLE_SECONDS } from "./history.ts";

/** What is wrong with a machine's backups: the last run failed, or none has worked for too long. */
export type BackupTrouble = "failed" | "stale";

/** What the hub keeps about one machine's backups between samples. */
export interface Kept {
  /** What was last said of them, ok when nothing was. */
  readonly said: "ok" | BackupTrouble;
  /** When the hub first saw them set up there. */
  readonly since: string;
  /** In how many samples in a row they were seen to be stale with that not yet said, and the last. */
  readonly stale?: { readonly samples: number; readonly at: string };
}

export interface Backups {
  readonly [machine: string]: Kept;
}

export interface BackupNotice {
  readonly kind: "backup";
  readonly machine: string;
  readonly to: Kept["said"];
  /** When the last backup that worked ended, or null when none has. */
  readonly workedAt: string | null;
  readonly at: string;
}

const HOUR_MS = 60 * 60 * 1000;

/** Backups run each night, so this is one missed night and some slack. */
export const STALE_MS = 48 * HOUR_MS;

/**
 * How many samples backups are seen to be stale in before it is said. A machine that was off for
 * days makes up its missed backup up to 20 minutes after it starts, and the backup takes a while.
 */
export const STALE_SAMPLES = 60;

const IN_A_ROW_MS = 2.5 * SAMPLE_SECONDS * 1000;

const standing = (backup: Backup, since: string, now: string) => {
  if (backup.last === "failed") {
    return "failed" satisfies Kept["said"];
  }

  const from = Date.parse(workedAt(backup) ?? since);

  return (
    Date.parse(now) - from > STALE_MS ? "stale" : "ok"
  ) satisfies Kept["said"];
};

/** What is kept of some backups, given `before` and how they stand at `now`. */
export const nextKeptBackups = (before: Kept, backup: Backup, now: string) => {
  const { since } = before;
  const said = standing(backup, since, now);
  const { stale } = before;

  const passed =
    stale === undefined ? 0 : Date.parse(now) - Date.parse(stale.at);

  const samples =
    stale !== undefined && passed > 0 && passed < IN_A_ROW_MS
      ? stale.samples + 1
      : 1;

  return said === "stale" && before.said === "ok" && samples < STALE_SAMPLES
    ? ({ since, said: "ok", stale: { samples, at: now } } satisfies Kept)
    : ({ since, said } satisfies Kept);
};

const answers = ({ vitals, workspace }: Machine) =>
  vitals !== null && (workspace === undefined || workspace.missing === null);

/**
 * A machine's backups are in trouble when the last run failed, or when none has worked for
 * `STALE_MS`, counted from when the hub first saw them set up where none ever has. That is said once
 * when it starts and once when they work again. A run that fails is said at once, and stale backups
 * after `STALE_SAMPLES` in a row, the first time the hub hears of a machine too. A machine or a hub
 * that was away for more than a sample starts that row again. A machine that does not report, and one whose workspace does not answer devboxd, keeps what was said about it, since
 * the hub would not hear of a backup there. One that reports and has none set up is forgotten.
 */
export const nextBackups = (
  previous: Backups | undefined,
  snapshot: Snapshot
) => {
  const at = snapshot.generatedAt;
  const earlier = new Map(Object.entries(previous ?? {}));
  const backups = new Map(earlier);
  const notices: BackupNotice[] = [];

  for (const machine of snapshot.machines) {
    const { backup, name } = machine;
    const before = earlier.get(name) ?? { said: "ok", since: at };

    if (answers(machine) && backup === null) {
      backups.delete(name);
    } else if (answers(machine) && backup !== null) {
      const kept = nextKeptBackups(before, backup, at);
      backups.set(name, kept);

      if ((before.said === "ok") !== (kept.said === "ok")) {
        notices.push({
          at,
          kind: "backup",
          machine: name,
          to: kept.said,
          workedAt: workedAt(backup),
        });
      }
    }
  }

  return { backups: Object.fromEntries(backups) satisfies Backups, notices };
};

/** What is wrong with each machine's backups, for the machines where something is. */
export const backupTroublesOf = (backups: Backups | undefined) =>
  Object.fromEntries(
    Object.entries(backups ?? {}).flatMap(([machine, { said }]) =>
      said === "ok" ? [] : [[machine, said] as const]
    )
  );

/** How many whole days are between two times. */
export const daysBetween = (from: string, to: string) =>
  Math.floor((Date.parse(to) - Date.parse(from)) / (24 * HOUR_MS));

export const backupSentence = ({
  at,
  machine,
  to,
  workedAt: worked,
}: BackupNotice) => {
  if (to === "ok") {
    return `Backups on ${machine} work again`;
  }

  if (to === "failed") {
    return `The last backup on ${machine} failed`;
  }

  return worked === null
    ? `No backup on ${machine} has worked yet`
    : `No backup on ${machine} has worked for ${daysBetween(worked, at)} days`;
};
