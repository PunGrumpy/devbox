import { z } from "zod";

import type { Backup, BackupSetup, Machine } from "@/lib/machines";
import type { SetupStop } from "@/lib/memory-backups";

import { datasetOf } from "./datasets";
import type { FakeMachine, Snapshot } from "./fake-hub";
import { refuse } from "./refuse";
import { newSealKey, openPlace } from "./unseal";
import type { Place, SealKey } from "./unseal";

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const DAY_HOURS = 24;

const FIRST_BACKUP_MS = 4 * SECOND;

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;

const started = Math.floor(performance.timeOrigin);

const ago = (hours: number) => new Date(started - hours * HOUR).toISOString();

const hash = (seed: string) =>
  new Bun.CryptoHasher("sha256").update(seed).digest("hex");

const TAKES = ["claude", "claude-json", "codex", "agents", "t3"];

const snapshotsOf = (name: string, newest: number, count = 7) =>
  Array.from({ length: count }, (_, index) => ({
    at: ago(newest + index * DAY_HOURS),
    bytes: Math.round(214e6 - index * 3.4e6),
    id: hash(`${name}-${index}`),
  }));

type Stood = Pick<FakeMachine, "backup" | "backupSetup">;

const NOT_SET_UP = {
  off: false,
  place: null,
  running: false,
  snapshots: [],
  takes: [],
  timer: "off",
  why: null,
} satisfies BackupSetup;

const setUp = (name: string, over: Partial<BackupSetup> = {}) =>
  ({
    ...NOT_SET_UP,
    place: "r2",
    snapshots: snapshotsOf(name, 6),
    takes: TAKES,
    timer: "on",
    ...over,
  }) satisfies BackupSetup;

const worked = (hours: number) =>
  ({ at: ago(hours), last: "ok" }) satisfies Backup;

const SOME = new Map<string, Stood>([
  ["edge-7", { backup: worked(6), backupSetup: setUp("edge-7") }],
  [
    "build-2",
    {
      backup: { at: ago(6), last: "failed", workedAt: ago(54) },
      backupSetup: setUp("build-2", {
        place: "s3",
        snapshots: snapshotsOf("build-2", 54),
        why: "unable to save snapshot: client.PutObject: the bucket has no room left for this account",
      }),
    },
  ],
  [
    "node-8",
    {
      backup: worked(4 * DAY_HOURS),
      backupSetup: setUp("node-8", {
        snapshots: snapshotsOf("node-8", 4 * DAY_HOURS, 2),
      }),
    },
  ],
  ["node-10", { backupSetup: NOT_SET_UP }],
  ["node-11", { backupSetup: NOT_SET_UP }],
  [
    "node-12",
    {
      backupSetup: setUp("node-12", {
        off: true,
        snapshots: snapshotsOf("node-12", 9 * DAY_HOURS, 3),
        timer: "off",
      }),
    },
  ],
  [
    "mini-5",
    {
      backupSetup: { ...NOT_SET_UP, timer: "none" },
    },
  ],
]);

const FLEETS = ["all", "hand", "none", "some"] as const;

const FLEET = /(?:^|;\s*)devbox-backups=(?<fleet>[a-z]+)/u;

const cookieOf = (request: Request) => request.headers.get("cookie") ?? "";

const fleetOf = (request: Request) => {
  const asked = FLEET.exec(cookieOf(request))?.groups?.fleet;

  const usual = datasetOf(request) === "yours" ? "none" : "some";

  return FLEETS.find((each) => each === asked) ?? usual;
};

const STOPS = {
  "keys-refused": 23,
  "no-answer": 22,
  "no-bucket": 24,
  "no-timer": 29,
  "no-tools": 21,
  "not-started": 30,
  storage: 26,
  unopened: 20,
  unwritten: 27,
  up: 28,
  "wrong-password": 25,
} as const satisfies Record<SetupStop, number>;

const STOP_NAMES = [
  "keys-refused",
  "no-answer",
  "no-bucket",
  "no-timer",
  "no-tools",
  "not-started",
  "storage",
  "unopened",
  "unwritten",
  "up",
  "wrong-password",
] as const satisfies readonly SetupStop[];

const ENDS = [...STOP_NAMES, "first"] as const;

type End = (typeof ENDS)[number];

const END = /(?:^|;\s*)devbox-backups-end=(?<end>[a-z-]+)/u;

const endOf = (request: Request, index: number) => {
  const asked = END.exec(cookieOf(request))?.groups?.end;

  return asked === "each"
    ? (ENDS[index % ENDS.length] ?? null)
    : (ENDS.find((each) => each === asked) ?? null);
};

const STEPS = {
  kept: "backups: kept the settings",
  opened: "backups: opened the settings",
  started: "backups: started the first backup",
  tried: "backups: the storage takes backups from this machine",
} as const;

const UP_LINES = [
  "Checking the machine",
  "Writing devbox-backup.timer",
  "Done",
];

const linesTo = (stop: SetupStop | null) => {
  if (stop === null) {
    return [STEPS.opened, STEPS.tried, STEPS.kept, ...UP_LINES, STEPS.started];
  }

  const error = `error: this fake machine stops here: ${stop}`;

  if (stop === "unopened") {
    return [error];
  }

  if (stop === "unwritten") {
    return [STEPS.opened, STEPS.tried, error];
  }

  return stop === "no-timer" || stop === "not-started" || stop === "up"
    ? [STEPS.opened, STEPS.tried, STEPS.kept, error]
    : [STEPS.opened, error];
};

const keys = new Map<string, SealKey>();
const changed = new Map<string, Stood>();
const passwords = new Map<string, string>();

const idOf = (request: Request, name: string) =>
  `${datasetOf(request)}/${fleetOf(request)}/${name}`;

const keyOf = (id: string) => {
  const key = keys.get(id) ?? newSealKey();

  keys.set(id, key);

  return key;
};

const stoodAtFirst = (
  request: Request,
  { backup, backupSetup, name }: Machine | FakeMachine
) => {
  const fleet = fleetOf(request);

  if (fleet === "some" || backupSetup === undefined) {
    return { backup, backupSetup } satisfies Stood;
  }

  const { timer: was } = backupSetup;

  if (fleet === "hand") {
    const timer = was === "none" ? "none" : "on";

    return {
      backup: worked(6),
      backupSetup: setUp(name, { timer, place: "other" }),
    } satisfies Stood;
  }

  if (fleet === "none" || was === "none") {
    const timer = was === "none" ? "none" : "off";

    return { backupSetup: { ...NOT_SET_UP, timer } } satisfies Stood;
  }

  return { backup: worked(6), backupSetup: setUp(name) } satisfies Stood;
};

const standingOf = (request: Request, machine: Machine | FakeMachine) => {
  const id = idOf(request, machine.name);
  const stood = changed.get(id) ?? stoodAtFirst(request, machine);

  return stood.backupSetup === undefined
    ? stood
    : ({
        ...stood,
        backupSetup: { ...stood.backupSetup, sealTo: keyOf(id).sealTo },
      } satisfies Stood);
};

/** How a machine of the demo stands with the backups of what its agents remember, before any ask. */
export const demoBackupsOf = (name: string) => SOME.get(name) ?? {};

/**
 * The snapshot as this hub answers it, with how the backups of agent memory stand by now. The
 * `devbox-backups` cookie says how they did at first: `none` set up, `all` set up from this page, all
 * set up by `hand`, or some of each.
 */
export const withMemoryBackups = (request: Request, shown: Snapshot) => {
  const machines = shown.machines.map(
    ({ backup, backupSetup, ...machine }) => ({
      ...machine,
      ...standingOf(request, { ...machine, backup, backupSetup }),
    })
  );

  const isAsWas = (name: string) =>
    fleetOf(request) === "some" && !changed.has(idOf(request, name));

  return {
    ...shown,
    backupTroubles: Object.fromEntries(
      machines.flatMap(({ backup, name }) => {
        const was = shown.backupTroubles[name];
        const now = backup?.last === "failed" ? ("failed" as const) : undefined;
        const trouble = isAsWas(name) ? was : now;

        return trouble === undefined ? [] : [[name, trouble] as const];
      })
    ),
    machines,
  } satisfies Snapshot;
};

const askSchema = z.discriminatedUnion("act", [
  z.strictObject({
    act: z.literal("turn-on"),
    settings: z.string().optional(),
  }),
  z.strictObject({ act: z.literal("run") }),
  z.strictObject({
    act: z.literal("restore"),
    snapshot: z.string().regex(/^[A-Za-z0-9]+$/u),
  }),
  z.strictObject({ act: z.literal("turn-off") }),
]);

const NOT_READ =
  'Send {"act": "turn-on", "settings": "<sealed settings>"}, {"act": "run"}, {"act": "restore", "snapshot": "<id>"} or {"act": "turn-off"}. A turn-on without "settings" uses the ones the machine kept.';

interface FakeRunAsked {
  readonly code?: number;
  readonly lines: readonly string[];
  readonly what: string;
}

interface MemoryOp {
  readonly machine: Machine | FakeMachine;
  /** Where the machine is among the hub's, which gives each its own way to stop. */
  readonly index: number;
  /** Starts a run on the machine and says its id and how long it takes. */
  readonly startRun: (asked: FakeRunAsked) => {
    readonly id: string;
    readonly takesMs: number;
  };
}

const later = (ms: number, act: () => void) => {
  setTimeout(act, ms);
};

const endBackup = (id: string, stood: Stood, fails: boolean) => {
  const { backupSetup = NOT_SET_UP } = stood;
  const { snapshots } = backupSetup;
  const at = new Date().toISOString();

  changed.set(id, {
    backup: fails
      ? { at, last: "failed", workedAt: snapshots.at(0)?.at ?? null }
      : { at, last: "ok" },
    backupSetup: {
      ...backupSetup,
      running: false,
      snapshots: fails
        ? snapshots
        : [
            { at, bytes: 217_300_000, id: hash(`${id}-${at}`) },
            ...snapshots,
          ].slice(0, 7),
      why: fails
        ? "unable to save snapshot: client.PutObject: Access Denied."
        : null,
    },
  });
};

const beginBackup = (id: string, stood: Stood, fails = false) => {
  const { backupSetup = NOT_SET_UP } = stood;

  const running = {
    ...stood,
    backupSetup: { ...backupSetup, running: true },
  } satisfies Stood;

  changed.set(id, running);
  later(FIRST_BACKUP_MS, () => {
    endBackup(id, running, fails);
  });
};

const spotOf = ({ bucket, endpoint, folder }: Place) =>
  [endpoint, bucket, folder].join("/");

const stopFor = (place: Place | null, end: End | null) => {
  if (end !== null && end !== "first") {
    return end;
  }

  const known = place === null ? undefined : passwords.get(spotOf(place));

  return known !== undefined && known !== place?.password
    ? ("wrong-password" as const)
    : null;
};

const keepsSettings = (stop: SetupStop | null) =>
  stop === null ||
  stop === "no-timer" ||
  stop === "not-started" ||
  stop === "up";

const turnOn = (
  request: Request,
  { index, machine, startRun }: MemoryOp,
  settings: string | undefined
) => {
  const id = idOf(request, machine.name);
  const stood = standingOf(request, machine);
  const setup = stood.backupSetup ?? NOT_SET_UP;
  const place = settings === undefined ? null : openPlace(keyOf(id), settings);

  if (settings === undefined ? setup.place === null : place === null) {
    return refuse(
      HTTP_CONFLICT,
      settings === undefined
        ? `${machine.name} did not take that: nothing backs up what agents remember on this machine.`
        : `${machine.name} did not take that: this machine cannot open those settings, which were sealed for another machine or before it changed its key.`
    );
  }

  const end = endOf(request, index);
  const stop = stopFor(place, end);

  const run = startRun({
    code: stop === null ? 0 : STOPS[stop],
    lines: linesTo(stop),
    what: "backup",
  });

  later(run.takesMs, () => {
    if (!keepsSettings(stop)) {
      return;
    }

    if (place !== null) {
      passwords.set(spotOf(place), place.password);
      keys.set(id, newSealKey());
    }

    const kind = (place?.endpoint ?? "").endsWith(".r2.cloudflarestorage.com")
      ? "r2"
      : "s3";

    const kept = {
      backup: place === null ? stood.backup : { last: "never" },
      backupSetup: {
        ...setup,
        off: false,
        place: place === null ? setup.place : kind,
        snapshots: place === null ? setup.snapshots : [],
        takes: TAKES,
        timer: stop === null || stop === "not-started" ? "on" : "off",
      },
    } satisfies Stood;

    if (stop === null) {
      beginBackup(id, kept, end === "first");
    } else {
      changed.set(id, kept);
    }
  });

  return Response.json({ asked: true, run: run.id }, { status: HTTP_ACCEPTED });
};

const RESTORE_LINES = [
  "repository opened",
  "restoring the snapshot",
  "Summary: Restored 1284 files/dirs (212.400 MiB)",
  "Nothing in your home folder changed. Copy what you want out of it.",
];

/**
 * Answers what the page asks about the backups of what a machine's agents remember. The
 * `devbox-backups-end` cookie says what stops each machine asked to set them up: one of the setup's
 * own stops, `first` for a first backup that fails, or `each` for another one on each machine.
 */
export const memoryOp = async (request: Request, op: MemoryOp) => {
  const asked = askSchema.safeParse(await request.json().catch(() => null));

  if (!asked.success) {
    return refuse(HTTP_BAD_REQUEST, NOT_READ);
  }

  const { data } = asked;
  const { machine, startRun } = op;
  const id = idOf(request, machine.name);
  const stood = standingOf(request, machine);
  const { backupSetup } = stood;

  if (data.act === "turn-on") {
    return turnOn(request, op, data.settings);
  }

  if (backupSetup === undefined || backupSetup.place === null) {
    return refuse(
      HTTP_CONFLICT,
      `${machine.name} did not take that: nothing backs up what agents remember on this machine.`
    );
  }

  if (data.act === "restore") {
    const run = startRun({ lines: RESTORE_LINES, what: "restore" });

    return Response.json(
      { asked: true, run: run.id },
      { status: HTTP_ACCEPTED }
    );
  }

  if (data.act === "run") {
    beginBackup(id, stood);

    return Response.json({ asked: true }, { status: HTTP_ACCEPTED });
  }

  changed.set(id, {
    backupSetup: { ...backupSetup, off: true, timer: "off" },
  });

  return Response.json({ asked: true }, { status: HTTP_OK });
};
