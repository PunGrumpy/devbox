import { packed } from "@devbox/machine/connections.ts";
import type { SentConnections } from "@devbox/machine/connections.ts";
import {
  databaseAskOf,
  databaseBackupAskOf,
  databaseNamed,
} from "@devbox/machine/database.ts";
import type {
  DatabaseAsk,
  DatabaseBackupAsk,
} from "@devbox/machine/database.ts";
import { journalReadOf, restartOf } from "@devbox/machine/fields.ts";
import type { JournalRead, Restart } from "@devbox/machine/fields.ts";
import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import {
  deployAskOf,
  projectAskOf,
  projectLogReadOf,
  projectNamed,
  secretAskOf,
} from "@devbox/machine/project.ts";
import type {
  DeployAsk,
  ProjectAsk,
  ProjectLogRead,
  SecretAsk,
} from "@devbox/machine/project.ts";
import {
  NO_PACKAGE_MANAGER,
  NO_UNATTENDED,
  notRunning,
  oneshotRefused,
  RESTART_UNFINISHED,
  UPDATES_RUNNING,
} from "@devbox/machine/signed.ts";
import type { Fields, RootOp } from "@devbox/machine/signed.ts";
import { UPDATES_UNIT } from "@devbox/machine/unit-names.ts";
import { Effect, Result, Semaphore } from "effect";

import { NO_CONNECTIONS } from "./connections/connections.ts";
import type { Connecting } from "./connections/connections.ts";
import { NO_DATABASES } from "./databases/databases.ts";
import type { Databases } from "./databases/databases.ts";
import { NO_PROJECTS } from "./deploy/projects.ts";
import type { LogTail, Projects, Refused, Taken } from "./deploy/projects.ts";
import { fitted } from "./fit.ts";
import { propertiesOf } from "./host/services.ts";
import { askUpdatesAgain } from "./host/updates.ts";
import { redactLines } from "./redact.ts";

/**
 * How long devboxd gives systemctl to restart a unit before it answers that the restart did not
 * finish. With `STATE_MS` it stays under the 30 s the hub waits for a restart's answer.
 */
export const RESTART_MS = 25_000;

const STATE_MS = 3000;

/** How long devboxd waits, once it has answered a reboot, before it asks systemd for one. */
export const REBOOT_AFTER_MS = 2000;

const JOURNAL_MS = 15_000;

const START_MS = 15_000;

/** How often devboxd looks whether the security updates it started have ended. */
export const UPDATES_LOOK_MS = 15_000;

/** How many entries before the ones asked for a journal read looks through for where a private key begins. */
export const JOURNAL_BEFORE = 500;

const RESTART_FAILED = "systemctl could not restart that unit";

const JOURNAL_FAILED = "journalctl could not read that unit's journal";

const UPDATES_FAILED = "systemd-run could not start the security updates";

const UPDATES_UNKNOWN =
  "systemctl did not say whether security updates already run, so devboxd started none";

/** The last lines of a unit's journal, and whether any were left out or shortened to fit. */
export interface Journal {
  readonly unit: string;
  readonly lines: readonly string[];
  readonly cut: boolean;
}

export type Body =
  | { readonly error: string }
  | { readonly restarted: string }
  | { readonly rebooting: true }
  | { readonly started: string }
  | { readonly removed: string }
  | { readonly project: string; readonly name: string }
  | { readonly backingUp: string }
  | { readonly database: string }
  | Taken
  | LogTail
  | SentConnections
  | Journal;

/**
 * How an op went: the status and body devboxd answers with, what the action log keeps of it, which
 * is never a journal's text, and what runs once the answer is sent, saying how that went.
 */
export interface Done {
  readonly status: number;
  readonly body: Body;
  readonly said: string;
  readonly after?: Effect.Effect<string, never, Host>;
}

const failed = (status: number, error: string, said = error) =>
  ({ status, said, body: { error } }) satisfies Done;

const firstLine = (ran: Ran) => {
  if (ran.code === TIMED_OUT) {
    return "did not finish in time";
  }

  const [first = ""] = ran.stderr.trim().split("\n");

  return first === "" ? `exit ${ran.code}` : first;
};

const shown = (unit: string, properties: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      ["systemctl", "show", `--property=${properties.join(",")}`, "--", unit],
      { timeoutMs: STATE_MS }
    );

    return ran.code === 0 ? ran.stdout : "";
  });

const WORD = /^[a-z-]+$/u;

type Verb = "try-restart" | "restart";

/** A state, as systemd's `ActiveState` and `SubState` say it, that devboxd restarts a unit in. */
export interface Restartable {
  readonly state: string;
  /** The one `SubState` this row takes, or `null` for any. */
  readonly sub: string | null;
  readonly verb: Verb;
}

/**
 * Every state devboxd restarts a unit in, for any `Type` but `oneshot`: a service with a running
 * process, one systemd waits to start again after it crashed, and one that failed. Every other state
 * is refused, and so nothing outside these rows runs. An `active` unit with no process, `exited`,
 * which is any unit with `RemainAfterExit=yes` once its command ended, is refused, since its restart
 * runs that command again. `try-restart` never starts a stopped unit, so one that stops after the
 * read stays stopped. A failed unit gets `restart`, the one case that starts a unit.
 */
export const RESTARTABLE: readonly Restartable[] = [
  { state: "active", sub: "running", verb: "try-restart" },
  { state: "activating", sub: "auto-restart", verb: "try-restart" },
  { state: "failed", sub: null, verb: "restart" },
];

/** A restart's verb, or why devboxd refuses it, with what it read of the unit. */
export type RestartVerdict =
  | { readonly verb: Verb; readonly saw: string }
  | { readonly refuse: string; readonly saw: string };

const RESTART_READ = ["ActiveState", "SubState", "Type"] as const;

/**
 * What devboxd does with a restart of `unit`, from what `systemctl show` printed of `RESTART_READ`,
 * "" when it printed nothing: the verb in `RESTARTABLE`, or why it refuses. Either way, `saw` says
 * what it read, for the action log. A oneshot unit is a job, which a restart runs again, so it has a
 * refusal of its own in every state. Any of the three missing, or not one word, is refused as a
 * unit devboxd does not see running.
 */
export const restartVerdict: (
  unit: string,
  printed: string
) => RestartVerdict = (unit, printed) => {
  const properties = propertiesOf(printed);

  const [state = "", sub = "", type = ""] = RESTART_READ.map(
    (name) => properties.get(name) ?? ""
  );

  if (![state, sub, type].every((word) => WORD.test(word))) {
    return {
      refuse: notRunning(unit),
      saw: `systemctl did not say ${unit}'s ActiveState, SubState and Type`,
    };
  }

  const saw = `${unit} was ${state} (${sub}), Type=${type}`;

  if (type === "oneshot") {
    return { refuse: oneshotRefused(unit), saw };
  }

  const row = RESTARTABLE.find(
    (r) => r.state === state && (r.sub === null || r.sub === sub)
  );

  return row === undefined
    ? { refuse: notRunning(unit), saw }
    : { verb: row.verb, saw };
};

const restartUnit = ({ unit }: Restart) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const verdict = restartVerdict(unit, yield* shown(unit, RESTART_READ));

    if ("refuse" in verdict) {
      return failed(409, verdict.refuse, `ran nothing, since ${verdict.saw}`);
    }

    const ran = yield* host.run(["systemctl", verdict.verb, "--", unit], {
      timeoutMs: RESTART_MS,
    });

    if (ran.code === TIMED_OUT) {
      return failed(504, RESTART_UNFINISHED);
    }

    return ran.code === 0
      ? ({
          status: 200,
          body: { restarted: unit },
          said: `ran systemctl ${verdict.verb}, since ${verdict.saw}`,
        } satisfies Done)
      : failed(502, RESTART_FAILED, firstLine(ran));
  });

const reboot = () =>
  Effect.succeed({
    status: 202,
    body: { rebooting: true },
    said: `answered, and asks systemd to reboot in ${REBOOT_AFTER_MS} ms`,
    after: Effect.gen(function* () {
      const host = yield* Host;
      yield* Effect.sleep(REBOOT_AFTER_MS);
      const ran = yield* host.run(["systemctl", "reboot"]);

      return ran.code === 0
        ? "ran systemctl reboot"
        : `systemctl reboot failed: ${firstLine(ran)}`;
    }),
  } satisfies Done);

const updater = Effect.gen(function* () {
  const host = yield* Host;

  if (yield* host.which("apt-get")) {
    return (yield* host.which("unattended-upgrade"))
      ? Result.succeed(["unattended-upgrade"])
      : Result.fail(failed(409, NO_UNATTENDED));
  }

  if (yield* host.which("dnf")) {
    return Result.succeed(["dnf", "-y", "upgrade", "--security"]);
  }

  return Result.fail(failed(409, NO_PACKAGE_MANAGER));
});

const ENDED = new Set(["inactive", "failed"]);

const updating = Semaphore.makeUnsafe(1);

const LOOKS_IN_AN_HOUR = (60 * 60 * 1000) / UPDATES_LOOK_MS;

const updatesEnded = Effect.gen(function* () {
  for (let look = 0; look < LOOKS_IN_AN_HOUR; look += 1) {
    yield* Effect.sleep(UPDATES_LOOK_MS);

    const state =
      propertiesOf(yield* shown(UPDATES_UNIT, ["ActiveState"])).get(
        "ActiveState"
      ) ?? "";

    if (ENDED.has(state)) {
      return `${UPDATES_UNIT} ended`;
    }
  }

  return `systemd did not say ${UPDATES_UNIT} ended in an hour`;
});

const updates = () =>
  updating.withPermits(1)(
    Effect.gen(function* () {
      const host = yield* Host;

      const state =
        propertiesOf(yield* shown(UPDATES_UNIT, ["ActiveState"])).get(
          "ActiveState"
        ) ?? "";

      if (!WORD.test(state)) {
        return failed(502, UPDATES_UNKNOWN);
      }

      if (!ENDED.has(state)) {
        return failed(409, UPDATES_RUNNING);
      }

      const command = yield* updater;

      if (Result.isFailure(command)) {
        return command.failure;
      }

      const started = yield* host.run(
        [
          "systemd-run",
          `--unit=${UPDATES_UNIT}`,
          "--description=Security updates a devbox hub asked for",
          "--collect",
          "--quiet",
          "--setenv=DEBIAN_FRONTEND=noninteractive",
          "--",
          ...command.success,
        ],
        { timeoutMs: START_MS }
      );

      return started.code === 0
        ? ({
            status: 202,
            body: { started: UPDATES_UNIT },
            said: `started ${command.success.join(" ")} in ${UPDATES_UNIT}`,
            after: updatesEnded.pipe(
              Effect.tap(() => askUpdatesAgain),
              Effect.map(
                (how) => `${how}, so devboxd asks again what is left to install`
              )
            ),
          } satisfies Done)
        : failed(502, UPDATES_FAILED, firstLine(started));
    })
  );

const ENTRY = /^(?!-- )\S/u;

/**
 * The newest `entries` of `printed`'s entries, as many of their lines as fit in `MAX_LOG_BYTES`,
 * each without its secrets and at most `MAX_LINE_CHARS` long, and whether any was left out or
 * shortened. The entries before those only tell whether a private key begins in them. One may
 * begin before them all, in entries journald dropped.
 */
export const journalOf = (unit: string, printed: string, entries: number) => {
  const all = printed.split("\n");
  const read = all.at(-1) === "" ? all.slice(0, -1) : all;
  const starts = read.flatMap((line, i) => (ENTRY.test(line) ? [i] : []));

  const lines = redactLines(
    read.map((text) => ({ text, opensBefore: false })),
    true
  ).slice(starts.at(-entries) ?? 0);

  return {
    unit,
    ...fitted(lines, JSON.stringify({ unit, lines: [], cut: true })),
  } satisfies Journal;
};

const journal = ({ unit, lines }: JournalRead) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      [
        "journalctl",
        "-u",
        unit,
        "-n",
        String(lines + JOURNAL_BEFORE),
        "--no-pager",
        "-o",
        "short-iso",
      ],
      { timeoutMs: JOURNAL_MS }
    );

    if (ran.code !== 0) {
      return failed(502, JOURNAL_FAILED, firstLine(ran));
    }

    const read = journalOf(unit, ran.stdout, lines);

    return {
      status: 200,
      body: read,
      said: `read ${read.lines.length} lines${read.cut ? ", cut to fit" : ""}`,
    } satisfies Done;
  });

const answered = <A extends Body>(
  asked: Effect.Effect<Result.Result<A, Refused>>,
  said: (body: A) => string
) =>
  Effect.map(
    asked,
    Result.match({
      onFailure: ({ error, status }) => failed(status, error),
      onSuccess: (body) =>
        ({ body, status: 200, said: said(body) }) satisfies Done,
    })
  );

/** What devboxd keeps going on the machine, which an op may be about. */
export interface Runs {
  readonly projects: Projects;
  readonly databases: Databases;
  readonly connections: Connecting;
}

/** What a machine without docker runs, which no hub may ask about its connections. */
export const RUNS_NOTHING: Runs = {
  projects: NO_PROJECTS,
  databases: NO_DATABASES,
  connections: NO_CONNECTIONS,
};

const deploying = ({ project, release }: Taken) =>
  `release ${release} of ${project} is on its way`;

const settleProject = (ask: ProjectAsk, { projects }: Runs) =>
  answered(projects.settle(ask), deploying);

const deployProject = (ask: DeployAsk, { projects }: Runs) =>
  answered(projects.deploy(ask), deploying);

const removeProject = (
  { project }: { readonly project: string },
  { databases, projects }: Runs
) =>
  answered(
    databases.unlessConnected(project, projects.remove(project)),
    () => `removed ${project}`
  );

const projectLog = (read: ProjectLogRead, { projects }: Runs) =>
  answered(projects.log(read), ({ lines }) => `read ${lines.length} lines`);

const projectSecret = (ask: SecretAsk, { projects }: Runs) =>
  answered(
    projects.secret(ask),
    ({ name, project }) =>
      `${ask.sealed === null ? "removed" : "wrote"} ${name} of ${project}`
  );

const backUpProject = (
  { project }: { readonly project: string },
  { projects }: Runs
) => answered(projects.backUp(project), () => `started a backup of ${project}`);

const settledBy = (ask: DatabaseAsk) => {
  switch (ask.act) {
    case "connect": {
      return `connected ${ask.project} to ${ask.database}, which has its address in ${ask.env}`;
    }

    case "disconnect": {
      return `disconnected ${ask.project} from ${ask.database}`;
    }

    case "make":
    case "update": {
      return `${ask.database} is on its way to the newest image of its version`;
    }

    default: {
      return ask satisfies never;
    }
  }
};

const settleDatabase = (ask: DatabaseAsk, { databases }: Runs) =>
  answered(databases.settle(ask), () => settledBy(ask));

const backUpDatabase = (ask: DatabaseBackupAsk, { databases }: Runs) =>
  answered(databases.backUp(ask), () =>
    ask.act === "dump"
      ? `started a backup of database ${ask.database}`
      : `${ask.database} is on its way from dump ${ask.dump} of ${ask.from}`
  );

const removeDatabase = (
  { database }: { readonly database: string },
  { databases }: Runs
) => answered(databases.remove(database), () => `removed ${database}`);

const readConnections = (_: typeof NO_PARAMS, { connections }: Runs) =>
  answered(
    Effect.map(connections.told, Result.map(packed)),
    ({ connections: told, cut }) =>
      `told ${told.length} connections${cut ? ", cut to fit" : ""}`
  );

const NO_PARAMS: Readonly<Record<string, never>> = {};

const noParams = () => Result.succeed(NO_PARAMS);

interface ParamsOf {
  readonly "restart-unit": Restart;
  readonly reboot: typeof NO_PARAMS;
  readonly updates: typeof NO_PARAMS;
  readonly journal: JournalRead;
  readonly project: ProjectAsk;
  readonly "remove-project": { readonly project: string };
  readonly deploy: DeployAsk;
  readonly "project-log": ProjectLogRead;
  readonly "project-secret": SecretAsk;
  readonly "backup-project": { readonly project: string };
  readonly database: DatabaseAsk;
  readonly "backup-database": DatabaseBackupAsk;
  readonly "remove-database": { readonly database: string };
  readonly connections: typeof NO_PARAMS;
}

/**
 * One op a hub may ask for: its parameters from a signed request or why they are refused, and what
 * it runs.
 */
export interface Op<P> {
  readonly params: (fields: Fields) => Result.Result<P, string>;
  readonly run: (params: P, runs: Runs) => Effect.Effect<Done, never, Host>;
}

/** Every op, by name, with its parameters and what it runs. */
export type OpTable = { readonly [K in RootOp]: Op<ParamsOf[K]> };

/**
 * The whole of what a hub may ask devboxd to do. Nothing outside this table runs, and a machine runs
 * only the ops its daemon.json allows. Security updates run in `UPDATES_UNIT`, a unit of their own,
 * so they outlive a restart of devboxd, their output is that unit's journal, and one runs at a time.
 */
export const OPS: OpTable = {
  "restart-unit": { params: restartOf, run: restartUnit },
  reboot: { params: noParams, run: reboot },
  updates: { params: noParams, run: updates },
  journal: { params: journalReadOf, run: journal },
  project: { params: projectAskOf, run: settleProject },
  "remove-project": { params: projectNamed, run: removeProject },
  deploy: { params: deployAskOf, run: deployProject },
  "project-log": { params: projectLogReadOf, run: projectLog },
  "project-secret": { params: secretAskOf, run: projectSecret },
  "backup-project": { params: projectNamed, run: backUpProject },
  database: { params: databaseAskOf, run: settleDatabase },
  "backup-database": { params: databaseBackupAskOf, run: backUpDatabase },
  "remove-database": { params: databaseNamed, run: removeDatabase },
  connections: { params: noParams, run: readConnections },
};

/**
 * The op `name` with its parameters from `fields`, ready to run on this machine and what it
 * `runs`, or why they are refused.
 */
export const opOf = <K extends RootOp>(name: K, fields: Fields, runs: Runs) => {
  const op: Op<ParamsOf[K]> = OPS[name];

  return Result.map(op.params(fields), (params) => ({
    params,
    run: op.run(params, runs),
  }));
};
