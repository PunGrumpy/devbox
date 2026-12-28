import { listed } from "@/lib/count";
import type { BackupSetup, Machine } from "@/lib/machines";
import { formatBytes } from "@/lib/machines";
import { may } from "@/lib/roles";

const PLACE_TEXT = new Map([
  ["r2", "Cloudflare R2"],
  ["s3", "S3 storage"],
]);

/** The kind of place a machine's backups go to, in words. A machine says no address. */
export const placeText = (place: string) =>
  PLACE_TEXT.get(place) ?? "a repository of its own";

const TAKES_TEXT = new Map([
  ["agents", "skills"],
  ["claude", "Claude Code"],
  ["claude-json", "Claude Code"],
  ["codex", "Codex"],
  ["cursor", "Cursor"],
  ["gemini", "Gemini"],
  ["grok", "Grok"],
  ["opencode", "OpenCode"],
  ["opencode-cfg", "OpenCode"],
  ["t3", "T3 Code"],
]);

/** What a machine's backups hold, each part by the name the page gives it and once. */
export const takesText = ({ takes }: Pick<BackupSetup, "takes">) =>
  takes.length === 0
    ? null
    : listed([...new Set(takes.map((name) => TAKES_TEXT.get(name) ?? name))]);

/** What a row says of the backups of what a machine's agents remember, under the machine's name. */
export const memoryAbout = ({ backupSetup }: Machine) => {
  if (backupSetup === undefined || backupSetup.place === null) {
    return "Agent memory";
  }

  const to = `Agent memory, to ${placeText(backupSetup.place)}`;

  return backupSetup.off || backupSetup.timer === "on"
    ? to
    : `${to}, with no nightly timer`;
};

/** How big the newest backup is, or null where the machine did not say. */
export const newestSize = ({ backupSetup }: Machine) => {
  const bytes = backupSetup?.snapshots.at(0)?.bytes ?? null;

  return bytes === null ? null : formatBytes(bytes);
};

/** What the hub can have a machine do about the backups of what its agents remember. */
export const MEMORY_ACTS = {
  "back-up": { busy: "Starting…", idle: "Back up now" },
  restore: { busy: "Asking…", idle: "Restore" },
  change: { busy: "", idle: "Change where they go" },
  "set-up": { busy: "", idle: "Set up" },
  "turn-off": { busy: "Turning off…", idle: "Turn off" },
  "turn-on": { busy: "Turning on…", idle: "Turn on" },
} as const;

export type MemoryAct = keyof typeof MEMORY_ACTS;

const FIELDS = {
  "back-up": { act: "run" },
  restore: {},
  change: {},
  "set-up": {},
  "turn-off": {},
  "turn-on": {},
} as const satisfies Record<MemoryAct, Parameters<typeof may>[2]>;

const doable = ({ timer, ...setup }: BackupSetup) => {
  const hasSystemd = timer !== "none";

  if (setup.place === null) {
    return hasSystemd ? (["set-up"] as const) : [];
  }

  return [
    ...(timer === "on" && !setup.running ? (["back-up"] as const) : []),
    ...(hasSystemd && timer !== "on" ? (["turn-on"] as const) : []),
    ...(setup.snapshots.length > 0 ? (["restore"] as const) : []),
    ...(hasSystemd ? (["change"] as const) : []),
    ...(timer === "on" ? (["turn-off"] as const) : []),
  ];
};

const isReached = ({ spoke, state }: Machine) =>
  spoke === "trusted" && state !== "offline";

/**
 * What the hub would take for the backups of what `machine`'s agents remember now, by how they are
 * set up and what the person may do, in the order a menu has them.
 */
export const memoryActsOn = (machine: Machine) =>
  machine.backupSetup === undefined || !isReached(machine)
    ? []
    : doable(machine.backupSetup).filter((act) =>
        may(machine.role, "backup-memory", FIELDS[act])
      );

/** What the page asks before it turns the backups on `name` off, which says what stays. */
export const turnOffQuestion = (name: string) =>
  `Turn off the backups of agent memory on ${name}? No new one is made until you turn them on again. Every backup, its password and its settings stay where they are.`;

interface SetupStand {
  readonly can: boolean;
  readonly isNew: boolean;
  readonly note: string | null;
}

const cannot = (note: string) =>
  ({ can: false, isNew: false, note }) satisfies SetupStand;

/**
 * Whether the setup can turn backups on for `machine`, whether it `isNew` and so picked at first, and
 * what to say of it there.
 */
export const setupStand = (machine: Machine) => {
  const { backupSetup, kind, spoke, state } = machine;

  if (state === "offline") {
    return cannot("Offline. It can be picked once it reports again.");
  }

  if (spoke !== "trusted") {
    return cannot(
      spoke === null
        ? "devbox is not set up on it for this hub."
        : "It does not trust this hub’s key, so the hub cannot ask."
    );
  }

  if (backupSetup === undefined) {
    return cannot("Its devbox is too old for this. Update it first.");
  }

  if (backupSetup.timer === "none") {
    return cannot(
      kind === "mac"
        ? "A Mac has no systemd to start one each night."
        : "It has no systemd to start one each night."
    );
  }

  if (backupSetup.sealTo === undefined) {
    return cannot("It could not keep a key to seal to. Its disk may be full.");
  }

  if (backupSetup.place === null) {
    return { can: true, isNew: true, note: null } satisfies SetupStand;
  }

  const to = placeText(backupSetup.place);

  return {
    can: true,
    isNew: false,
    note: backupSetup.off
      ? `Turned off. It went to ${to}.`
      : `Backs up to ${to} now. Pick it to move it.`,
  } satisfies SetupStand;
};

/** Whether nothing the hub can ask or read backs up what agents remember on any of `machines`. */
export const isNoneSetUp = (machines: readonly Machine[]) =>
  machines.every(
    ({ backup, backupSetup }) =>
      (backup === null || backup === undefined) &&
      (backupSetup === undefined || backupSetup.place === null)
  );

/** What the setup asks for, in order. */
export const BACKUP_SETUP_STEPS = [
  "Where they go",
  "Which machines",
  "Your password",
] as const;

/** When the last run of a machine's backups ended, or null where none did. */
export const lastRunAt = ({ backup }: Pick<Machine, "backup">) =>
  backup === null || backup === undefined || backup.last === "never"
    ? null
    : backup.at;

/** How the first backup goes on a machine whose last run before it ended at `was`. */
export const firstBackup = (machine: Machine, was: string | null) => {
  const { backup, backupSetup } = machine;
  const last = lastRunAt(machine);

  if (backupSetup?.running === true || last === null || last === was) {
    return { phase: "going" } as const;
  }

  return backup?.last === "failed"
    ? ({ phase: "failed", why: backupSetup?.why ?? null } as const)
    : ({ phase: "done", size: newestSize(machine) } as const);
};

/** What each machine goes through as its backups are turned on, as its row in the setup shows it. */
export const SETUP_PARTS = [
  { doing: "Opening its settings", key: "sealed", name: "Sealed" },
  { doing: "Trying the storage", key: "tried", name: "Tried" },
  { doing: "Setting it up", key: "set-up", name: "Set up" },
  { doing: "Making the first backup", key: "first", name: "First backup" },
] as const;

// WARNING: `devbox backup setup` prints these, from SETUP_STEPS in packages/machine/src/backup-settings.ts, and memory-backups.test.ts holds them to it.
const STEP_LINES = {
  kept: "backups: kept the settings",
  opened: "backups: opened the settings",
  started: "backups: started the first backup",
  tried: "backups: the storage takes backups from this machine",
} as const;

const PART_LINES = [STEP_LINES.opened, STEP_LINES.tried, STEP_LINES.started];

const says = (lines: readonly string[], step: string) =>
  lines.some((line) => line.includes(step));

/** How many of `SETUP_PARTS` a run that printed `lines` is through. */
export const partsDone = (lines: readonly string[]) =>
  PART_LINES.filter((step) => says(lines, step)).length;

/** Whether a run that printed `lines` kept the settings, so that trying again needs none sent. */
export const keptSettings = (lines: readonly string[]) =>
  says(lines, STEP_LINES.kept);

// WARNING: `devbox backup setup` ends with these, from SETUP_CODES in packages/machine/src/backup-settings.ts, and memory-backups.test.ts holds them to it.
const STOPS = new Map([
  [20, "unopened"],
  [21, "no-tools"],
  [22, "no-answer"],
  [23, "keys-refused"],
  [24, "no-bucket"],
  [25, "wrong-password"],
  [26, "storage"],
  [27, "unwritten"],
  [28, "up"],
  [29, "no-timer"],
  [30, "not-started"],
] as const);

type StopCode = Parameters<(typeof STOPS)["get"]>[0];

export type SetupStop = NonNullable<ReturnType<(typeof STOPS)["get"]>>;

const isStopCode = (code: number): code is StopCode =>
  [...STOPS.keys()].some((each) => each === code);

/** What stopped a run that ended with `code`, or null for a code the page does not know. */
export const stopOf = (code: number | null) =>
  code !== null && isStopCode(code) ? (STOPS.get(code) ?? null) : null;

interface StopWords {
  readonly next: string;
  readonly why: string;
}

const NOTHING_CHANGED = "Nothing changed there.";

/** What a row says of each thing that stops a setup on `name`: what is wrong, then what to do next. */
export const STOP_WORDS = {
  "keys-refused": () => ({
    next: "Check the bucket’s name, and that the keys may read and write in it.",
    why: "The storage refused these keys for this bucket.",
  }),
  "no-answer": (name) => ({
    next: `Check the account ID or the endpoint, and that ${name} reaches the internet.`,
    why: "No storage answered at that address.",
  }),
  "no-bucket": () => ({
    next: "Make the bucket, or correct its name.",
    why: "The storage has no bucket by that name.",
  }),
  "no-timer": (name) => ({
    next: `The settings are kept there. Run devbox backup run on ${name} from cron.`,
    why: "The machine has no timer to start one each night.",
  }),
  "no-tools": (name) => ({
    next: `Run sudo apt-get install restic sqlite3 on ${name}, then try again.`,
    why: "restic or sqlite3 is missing there, and devbox could not install it.",
  }),
  "not-started": () => ({
    next: "The first backup comes tonight, or try again now.",
    why: "Backups are on, but systemd did not start the first one.",
  }),
  storage: () => ({
    next: "See the log for what it said, then try again.",
    why: `The storage answered, and restic could not use it. ${NOTHING_CHANGED}`,
  }),
  unopened: () => ({
    next: "It changed its key. This page gets the new one within a minute, then try again.",
    why: "The machine could not open the settings.",
  }),
  unwritten: (name) => ({
    next: `Look at the disk of ${name}, then try again.`,
    why: `The machine could not keep the settings. ${NOTHING_CHANGED}`,
  }),
  up: (name) => ({
    next: `Run devbox up on ${name} to see why, then try again.`,
    why: "The settings are kept, but devbox up stopped before the nightly timer was on.",
  }),
  "wrong-password": () => ({
    next: "Choose “I have one already” and give that password, or name another bucket.",
    why: "Backups made with another password are already there.",
  }),
} satisfies Record<SetupStop, (name: string) => StopWords>;

/** What a row says of a run that ended in no way the page knows. */
export const lostWords = (name: string) =>
  ({
    next: `See the log, and Activity on the page of ${name}, then try again.`,
    why: "The setup stopped without saying why.",
  }) satisfies StopWords;

/** The folder a restore of `run` writes, under the home folder of the user devbox runs as. */
export const restoredFolder = (run: string) => `~/restored-${run}`;
