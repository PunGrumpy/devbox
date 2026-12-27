import { ENV_TAKEN } from "@devbox/machine/database.ts";
import { Host } from "@devbox/machine/host.ts";
import type { Http } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  ALREADY_LIVE,
  DEPLOY_RUNNING,
  DOMAIN_TAKEN,
  NO_DOCKER,
  NO_PROJECT,
  NOT_KEPT,
  PROJECT_UNWRITTEN,
  PUSH,
  REMOVE_UNFINISHED,
  SECRET_EMPTY,
  SECRET_MANY_LINES,
  SECRET_UNOPENED,
  SECRET_UNWRITTEN,
} from "@devbox/machine/project.ts";
import type {
  DeployAsk,
  Project,
  ProjectAsk,
  ProjectLogRead,
  ProjectStanding,
  SecretAsk,
} from "@devbox/machine/project.ts";
import { unseal } from "@devbox/machine/seal.ts";
import { moment } from "@devbox/machine/signed.ts";
import { Effect, Option, Queue, Redacted, Result, Semaphore } from "effect";
import type { FileSystem } from "effect";

import { fitted } from "../fit.ts";
import { redactLines } from "../redact.ts";
import { backupsHere } from "./backups.ts";
import { dockerAnswers, headOf, heldOf, saidBy } from "./docker.ts";
import {
  logFile,
  nowIso,
  readRecords,
  secretsOf,
  valuesOf,
  writeRecord,
  writeSecret,
} from "./files.ts";
import type { ProjectPlaces } from "./files.ts";
import { keep, keptOf, seenHere, takeOff } from "./keeper.ts";
import type { Kept, Shared } from "./keeper.ts";
import { deployKeyOf, gitEnvOf, sealKeyHere } from "./keys.ts";
import {
  askKept,
  askNew,
  askPushed,
  domainsHeld,
  firstOf,
  followedOf,
  nowFailed,
  releaseOf,
  reported,
  standing,
} from "./record.ts";
import type { Asked, ProjectRecord } from "./record.ts";
import { certificatesHere } from "./visitors.ts";

const LOG_READ_BYTES = 256 * 1024;

const LINES_BEFORE = 300;

/** How long the branch of a project that follows one goes unread, at the least and at the most. */
export const FOLLOW_MS = { least: 20_000, most: 60_000 };

const READ_EVERY_MS = 1200;

/**
 * How long devboxd rests between two rounds of reading the branches of `followed` projects: the fewer
 * there are, the sooner it sees a push. Each read costs the machine a git and the repo's host a visit.
 * With none to read it rests the longest.
 */
export const restOf = (followed: number) =>
  followed === 0
    ? FOLLOW_MS.most
    : Math.min(
        Math.max(followed * READ_EVERY_MS, FOLLOW_MS.least),
        FOLLOW_MS.most
      );

const UNREAD_MOST_MS = 4 * 60_000;

/**
 * How long a branch goes unread once `times` reads of it in a row failed: twice as long each time. A new
 * release or key ends the wait, since either may be what lets the machine in.
 */
export const waitAfter = (times: number) =>
  Math.min(FOLLOW_MS.least * 2 ** times, UNREAD_MOST_MS);

interface Failing {
  readonly releaseAndKey: string;
  readonly times: number;
  readonly until: number;
}

const FOLLOWED_AT_ONCE = 4;

/** Why devboxd did not do what was asked of a project: the status it answers with, and the reason. */
export interface Refused {
  readonly status: number;
  readonly error: string;
}

/** Refuses what was asked, and says why. */
export const refused = (status: number, error: string) =>
  Result.fail<Refused>({ status, error });

/** A release that is on its way, once a deploy was taken. */
export interface Taken {
  readonly project: string;
  readonly release: string;
}

/** The last lines of a project's log, with how the project stands. */
export interface LogTail {
  readonly project: ProjectStanding;
  readonly release: string;
  readonly log: ProjectLogRead["log"];
  readonly lines: readonly string[];
  readonly cut: boolean;
}

/** What came of something a hub asked: what it asked for, or why not. */
export type Asking<A> = Effect.Effect<Result.Result<A, Refused>>;

/** A name in a project's env file that devboxd itself sets, and which values there it may replace. */
export interface OwnEnv {
  readonly project: string;
  readonly name: string;
  readonly isOwn: (value: string) => boolean;
}

/** The projects devboxd runs, and all a hub may ask of them. */
export interface Projects {
  /** Sets a project up, or changes it, and deploys it. */
  readonly settle: (ask: ProjectAsk) => Asking<Taken>;
  readonly deploy: (ask: DeployAsk) => Asking<Taken>;
  readonly remove: (project: string) => Asking<{ readonly removed: string }>;
  readonly log: (read: ProjectLogRead) => Asking<LogTail>;
  /** Writes or removes a secret, which the next container the project starts gets. */
  readonly secret: (
    ask: SecretAsk
  ) => Asking<{ readonly project: string; readonly name: string }>;
  /** Whether `setEnv` would take a value now, said as the name of the project. */
  readonly takesEnv: (env: OwnEnv) => Asking<string>;
  /**
   * Has the env file of a project give a name `value`, or no value where that is null, which the next
   * container it starts gets. It refuses to touch a value that is not devboxd's own.
   */
  readonly setEnv: (
    env: OwnEnv,
    value: Redacted.Redacted | null
  ) => Asking<string>;
  readonly backUp: (project: string) => Asking<{ readonly backingUp: string }>;
  readonly list: Effect.Effect<readonly Project[]>;
  /** Ends once `list` may say something it did not say when this last ended. */
  readonly changed: Effect.Effect<void>;
}

const noProjects = Effect.succeed(refused(409, NO_DOCKER));

/** The projects of a machine that runs none. */
export const NO_PROJECTS: Projects = {
  settle: () => noProjects,
  deploy: () => noProjects,
  remove: () => noProjects,
  log: () => noProjects,
  secret: () => noProjects,
  takesEnv: () => noProjects,
  setEnv: () => noProjects,
  backUp: () => noProjects,
  list: Effect.succeed([]),
  changed: Effect.never,
};

type Machine = FileSystem.FileSystem | Host;

type Needs = Machine | Http | Output;

const tailOf = (printed: string, lines: number) => {
  const all = printed.replace(/\n$/u, "").split("\n");

  return redactLines(
    all.map((text) => ({ text, opensBefore: false })),
    true
  )
    .slice(-lines)
    .filter((line, i, tail) => tail.length > 1 || line !== "" || i > 0);
};

const isFree = (kepts: Iterable<Kept>, record: ProjectRecord) => {
  const wanted = new Set(domainsHeld(record));

  return [...kepts].every(
    (other) =>
      other.name === record.name ||
      !domainsHeld(other.record).some((domain) => wanted.has(domain))
  );
};

const askedOf = (
  { record }: Kept,
  { project: _project, release }: Pick<DeployAsk, "project" | "release">,
  asked: Asked
) => {
  const { kept, live, next } = record.deployment;

  if (record.leaving) {
    return refused(502, REMOVE_UNFINISHED);
  }

  if (next !== null) {
    return refused(409, DEPLOY_RUNNING);
  }

  if (release !== null && release === live) {
    return refused(409, ALREADY_LIVE);
  }

  if (release !== null && release !== kept) {
    return refused(409, NOT_KEPT);
  }

  const to =
    release === null ? askNew(record, null, asked) : askKept(record, asked);

  return to === null ? refused(409, DEPLOY_RUNNING) : Result.succeed(to);
};

const isOneLine = (value: string) => !/[\n\r\0]/u.test(value);

const whenDocker = <A, R>(
  then: Effect.Effect<Result.Result<A, Refused>, never, R>
) =>
  Effect.flatMap(dockerAnswers, (answers) =>
    answers ? then : Effect.succeed(refused(409, NO_DOCKER))
  );

/**
 * The projects under `places`, taken up as they are written down, each kept by a fiber of its own
 * that lives as long as the scope does.
 */
export const projectsHere = (places: ProjectPlaces) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<Needs>();
    const out = yield* Output;
    const scope = yield* Effect.scope;

    const shared: Shared = {
      seen: yield* seenHere,
      writing: Semaphore.makeUnsafe(1),
      moving: Semaphore.makeUnsafe(1),
      changes: yield* Queue.sliding<true>(1),
    };

    const sealKey = yield* Effect.cached(
      Effect.uninterruptible(sealKeyHere(places))
    );

    const backups = yield* backupsHere(
      places,
      Queue.offer(shared.changes, true)
    );

    const kepts = new Map<string, Kept>();

    const drop = (kept: Kept) => {
      if (kepts.get(kept.name) === kept) {
        kepts.delete(kept.name);
        Queue.offerUnsafe(shared.changes, true);
      }
    };

    const carry = (record: ProjectRecord) =>
      Effect.gen(function* () {
        const kept = yield* keptOf(places, record, shared);
        kepts.set(record.name, kept);
        yield* Effect.forkIn(
          Effect.andThen(
            keep(kept),
            Effect.sync(() => {
              drop(kept);
            })
          ),
          scope
        );
      });

    const take = (record: ProjectRecord) =>
      Effect.gen(function* () {
        if (!isFree(kepts.values(), record)) {
          return refused(409, DOMAIN_TAKEN);
        }

        const written = yield* writeRecord(places, record).pipe(Effect.option);

        if (Option.isNone(written)) {
          return refused(500, PROJECT_UNWRITTEN);
        }

        const kept = kepts.get(record.name);

        if (kept === undefined) {
          yield* carry(record);
        } else {
          kept.record = record;
          kept.starts = 0;
          yield* Queue.offer(kept.nudge, true);
        }

        yield* Queue.offer(shared.changes, true);

        return Result.succeed<Taken>({
          project: record.name,
          release: record.deployment.next ?? "",
        });
      });

    const here = (project: string) => {
      const kept = kepts.get(project);

      return kept === undefined
        ? refused(404, NO_PROJECT)
        : Result.succeed(kept);
    };

    const settle = ({ by, spec }: ProjectAsk) =>
      whenDocker(
        shared.writing.withPermit(
          Effect.gen(function* () {
            const asked = { by, at: yield* nowIso };
            const kept = kepts.get(spec.name);

            if (kept?.record.leaving === true) {
              return refused(502, REMOVE_UNFINISHED);
            }

            const held =
              kept === undefined
                ? yield* heldOf(spec.name).pipe(Effect.option)
                : Option.some([]);

            if (Option.isNone(held)) {
              return refused(409, NO_DOCKER);
            }

            const record =
              kept === undefined
                ? firstOf(spec, held.value, asked)
                : askNew(kept.record, spec, asked);

            return record === null
              ? refused(409, DEPLOY_RUNNING)
              : yield* take(record);
          })
        )
      );

    const deploy = (ask: DeployAsk) =>
      whenDocker(
        shared.writing.withPermit(
          Effect.gen(function* () {
            const asked = { by: ask.by, at: yield* nowIso };

            const record = Result.flatMap(here(ask.project), (kept) =>
              askedOf(kept, ask, asked)
            );

            return Result.isFailure(record)
              ? Result.fail(record.failure)
              : yield* take(record.success);
          })
        )
      );

    const leaving = (project: string) =>
      shared.writing.withPermit(
        Effect.gen(function* () {
          const found = here(project);

          if (Result.isFailure(found)) {
            return Result.fail(found.failure);
          }

          const kept = found.success;

          if (kept.record.leaving) {
            return Result.succeed(kept);
          }

          if (kept.record.deployment.next !== null) {
            return refused(409, DEPLOY_RUNNING);
          }

          const record = { ...kept.record, leaving: true };

          const written = yield* writeRecord(places, record).pipe(
            Effect.option
          );

          if (Option.isNone(written)) {
            return refused(500, PROJECT_UNWRITTEN);
          }

          kept.record = record;

          return Result.succeed(kept);
        })
      );

    const remove = (project: string) =>
      whenDocker(
        Effect.gen(function* () {
          const kept = yield* leaving(project);

          if (Result.isFailure(kept)) {
            return Result.fail(kept.failure);
          }

          const gone = yield* takeOff(kept.success).pipe(Effect.result);

          if (Result.isFailure(gone)) {
            yield* out.log(
              `devboxd: project ${project} is not all removed: ${gone.failure.message}`
            );

            return refused(502, REMOVE_UNFINISHED);
          }

          drop(kept.success);
          yield* Queue.offer(kept.success.nudge, true);

          return Result.succeed({ removed: project });
        })
      );

    const certificates = Effect.suspend(() =>
      [...kepts.values()].some(({ record }) =>
        record.releases.some(({ spec }) => spec.https)
      )
        ? certificatesHere
        : Effect.succeed(new Set<string>())
    );

    const shown = (kept: Kept, held: ReadonlySet<string>) =>
      Effect.gen(function* () {
        const { name, record } = kept;
        const { sealTo } = yield* sealKey;

        return reported(record, {
          sealTo,
          backup: yield* backups.shown(name),
          certificates: held,
          data: kept.data,
          deployKey: yield* deployKeyOf(
            places,
            name,
            record.releases[0].spec.source
          ),
          running: kept.isLiveUp,
          secrets: yield* secretsOf(places, name),
          watch: kept.checks.last?.watch ?? null,
        });
      });

    const opened = ({ name, project, sealed }: SecretAsk) =>
      sealed === null
        ? Effect.succeed(Result.succeed(null))
        : Effect.flatMap(sealKey, (key) =>
            Effect.tryPromise(
              async () =>
                await unseal(key, { name, project }, Redacted.value(sealed))
            )
          ).pipe(
            Effect.match({
              onFailure: () => refused(409, SECRET_UNOPENED),
              onSuccess: (value) => {
                if (value === "") {
                  return refused(400, SECRET_EMPTY);
                }

                return isOneLine(value)
                  ? Result.succeed(value)
                  : refused(400, SECRET_MANY_LINES);
              },
            })
          );

    const secret = (ask: SecretAsk) =>
      Effect.gen(function* () {
        const { name, project } = ask;
        const found = here(project);

        if (Result.isFailure(found)) {
          return Result.fail(found.failure);
        }

        const value = yield* opened(ask);

        if (Result.isFailure(value)) {
          return Result.fail(value.failure);
        }

        return yield* shared.writing.withPermit(
          Effect.gen(function* () {
            const kept = here(project);

            if (Result.isFailure(kept)) {
              return Result.fail(kept.failure);
            }

            const written = yield* writeSecret(
              places,
              project,
              name,
              value.success
            ).pipe(Effect.option);

            if (Option.isNone(written)) {
              return refused(500, SECRET_UNWRITTEN);
            }

            yield* Queue.offer(shared.changes, true);

            return Result.succeed({ name, project });
          })
        );
      });

    const envValues = ({ isOwn, name, project }: OwnEnv) =>
      Effect.gen(function* () {
        const kept = here(project);

        if (Result.isFailure(kept)) {
          return Result.fail(kept.failure);
        }

        if (kept.success.record.leaving) {
          return refused(502, REMOVE_UNFINISHED);
        }

        const values = yield* valuesOf(places, project, name).pipe(
          Effect.option
        );

        if (Option.isNone(values)) {
          return refused(500, SECRET_UNWRITTEN);
        }

        return values.value.every(isOwn)
          ? Result.succeed(values.value)
          : refused(409, ENV_TAKEN);
      });

    const setEnv = (env: OwnEnv, value: Redacted.Redacted | null) =>
      shared.writing.withPermit(
        Effect.gen(function* () {
          const held = yield* envValues(env);

          if (Result.isFailure(held)) {
            return Result.fail(held.failure);
          }

          if (value === null && held.success.length === 0) {
            return Result.succeed(env.project);
          }

          const written = yield* writeSecret(
            places,
            env.project,
            env.name,
            value === null ? null : Redacted.value(value)
          ).pipe(Effect.option);

          if (Option.isNone(written)) {
            return refused(500, SECRET_UNWRITTEN);
          }

          yield* Queue.offer(shared.changes, true);

          return Result.succeed(env.project);
        })
      );

    const backUp = (project: string) =>
      Effect.gen(function* () {
        const kept = here(project);

        if (Result.isFailure(kept)) {
          return Result.fail(kept.failure);
        }

        return kept.success.record.leaving
          ? refused(502, REMOVE_UNFINISHED)
          : yield* backups.start(project);
      });

    const keepingData = Effect.sync(() =>
      [...kepts.values()].flatMap(({ data, name, record }) =>
        data.length === 0 || record.leaving ? [] : [name]
      )
    );

    const failing = new WeakMap<Kept, Failing>();

    const headAt = (
      kept: Kept,
      source: NonNullable<ReturnType<typeof followedOf>>
    ) =>
      Effect.gen(function* () {
        const env = yield* gitEnvOf(places, kept.name, source);
        const key = yield* deployKeyOf(places, kept.name, source);
        const releaseAndKey = `${kept.record.releases[0].id} ${key}`;
        const last = failing.get(kept);

        const before =
          last?.releaseAndKey === releaseAndKey ? last : { times: 0, until: 0 };

        const { steady } = yield* moment;

        if (steady < before.until) {
          return null;
        }

        const head = yield* headOf(source, env).pipe(
          Effect.tapError(() =>
            Effect.sync(() => {
              const times = before.times + 1;
              failing.set(kept, {
                releaseAndKey,
                times,
                until: steady + waitAfter(times),
              });
            })
          )
        );

        failing.delete(kept);

        return head;
      });

    const pull = (kept: Kept) =>
      Effect.gen(function* () {
        const source = followedOf(kept.record);
        const [{ id: newest }] = kept.record.releases;

        if (source === null || kept.record.deployment.next !== null) {
          return;
        }

        const head = yield* headAt(kept, source);

        if (head === null) {
          return;
        }

        yield* shared.writing.withPermit(
          Effect.gen(function* () {
            // WARNING: a release asked for while git read the branch may be of a later commit than `head`.
            const isCurrent =
              kepts.get(kept.name) === kept &&
              kept.record.releases[0].id === newest;

            const asked = { at: yield* nowIso, by: PUSH };
            const record = askPushed(kept.record, { head, source }, asked);

            if (record === null || !isCurrent) {
              return;
            }

            const taken = yield* take(record);

            if (Result.isFailure(taken)) {
              yield* take(nowFailed(record, asked.at, taken.failure.error));
            }
          })
        );
      }).pipe(Effect.ignore);

    const followed = Effect.sync(
      () =>
        [...kepts.values()].filter(({ record }) => followedOf(record) !== null)
          .length
    );

    const following = Effect.forever(
      Effect.andThen(
        Effect.flatMap(followed, (many) => Effect.sleep(restOf(many))),
        Effect.suspend(() =>
          Effect.forEach([...kepts.values()], pull, {
            concurrency: FOLLOWED_AT_ONCE,
            discard: true,
          })
        )
      )
    );

    const printed = (read: ProjectLogRead, release: string) =>
      Effect.gen(function* () {
        const lines = read.lines + LINES_BEFORE;

        if (read.log === "app") {
          return Option.getOrElse(
            yield* saidBy(read.project, release, lines),
            () => ""
          );
        }

        const host = yield* Host;

        const ran = yield* host.run([
          "tail",
          "-c",
          String(LOG_READ_BYTES),
          "--",
          logFile(places, read.project, release),
        ]);

        return ran.stdout;
      });

    const log = (read: ProjectLogRead) =>
      Effect.gen(function* () {
        const kept = here(read.project);

        if (Result.isFailure(kept)) {
          return Result.fail(kept.failure);
        }

        const { deployment } = kept.success.record;
        const newest = kept.success.record.releases[0].id;

        const usual = read.log === "app" ? (deployment.live ?? newest) : newest;

        const release = read.release ?? usual;

        const lines =
          releaseOf(kept.success.record, release) === undefined
            ? []
            : tailOf(yield* printed(read, release), read.lines);

        const around = {
          release,
          log: read.log,
          project: standing(kept.success.record, kept.success.isLiveUp),
        };

        return Result.succeed<LogTail>({
          ...around,
          ...fitted(lines, JSON.stringify({ ...around, lines: [], cut: true })),
        });
      });

    const list = Effect.gen(function* () {
      const held = yield* certificates;

      return yield* Effect.forEach(kepts.values(), (kept) => shown(kept, held));
    });

    const { records, unread } = yield* readRecords(places);

    for (const file of unread) {
      yield* out.log(`devboxd: cannot read the project in ${file}`);
    }

    for (const record of records) {
      yield* carry(record);
    }

    yield* Effect.forkIn(following, scope);
    yield* Effect.forkIn(backups.nightly(keepingData), scope);

    const given = Effect.provideContext(context);

    return {
      settle: (ask) => given(settle(ask)),
      deploy: (ask) => given(deploy(ask)),
      remove: (project) => given(remove(project)),
      log: (read) => given(log(read)),
      secret: (ask) => given(secret(ask)),
      takesEnv: (env) =>
        given(
          Effect.map(envValues(env), (held) =>
            Result.isFailure(held)
              ? Result.fail(held.failure)
              : Result.succeed(env.project)
          )
        ),
      setEnv: (env, value) => given(setEnv(env, value)),
      backUp: (project) => given(backUp(project)),
      list: given(list),
      changed: Effect.asVoid(Queue.take(shared.changes)),
    } satisfies Projects;
  });
