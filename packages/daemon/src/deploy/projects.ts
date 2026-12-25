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
  REMOVE_UNFINISHED,
} from "@devbox/machine/project.ts";
import type {
  DeployAsk,
  Project,
  ProjectAsk,
  ProjectLogRead,
} from "@devbox/machine/project.ts";
import { Effect, Option, Queue, Result, Semaphore } from "effect";
import type { FileSystem } from "effect";

import { fitted } from "../fit.ts";
import { redactLines } from "../redact.ts";
import { dockerAnswers, saidBy } from "./docker.ts";
import {
  logFile,
  nowIso,
  readRecords,
  secretsOf,
  writeRecord,
} from "./files.ts";
import type { ProjectPlaces } from "./files.ts";
import { keep, keptOf, takeOff } from "./keeper.ts";
import type { Kept, Shared } from "./keeper.ts";
import {
  askKept,
  askNew,
  domainsHeld,
  firstOf,
  lastAsked,
  releaseOf,
  reported,
} from "./record.ts";
import type { Asked, ProjectRecord } from "./record.ts";
import { certificatesHere } from "./visitors.ts";

const LOG_READ_BYTES = 256 * 1024;

const LINES_BEFORE = 300;

/** Why devboxd did not do what was asked of a project: the status it answers with, and the reason. */
export interface Refused {
  readonly status: number;
  readonly error: string;
}

const refused = (status: number, error: string) =>
  Result.fail<Refused>({ status, error });

/** A release that is on its way, once a deploy was taken. */
export interface Taken {
  readonly project: string;
  readonly release: string;
}

/** The last lines of a project's log, with the project as it stands. */
export interface LogTail {
  readonly project: Project;
  readonly release: string;
  readonly log: ProjectLogRead["log"];
  readonly lines: readonly string[];
  readonly cut: boolean;
}

type Asking<A> = Effect.Effect<Result.Result<A, Refused>>;

/** The projects devboxd runs, and all a hub may ask of them. */
export interface Projects {
  /** Sets a project up, or changes it, and deploys it. */
  readonly settle: (ask: ProjectAsk) => Asking<Taken>;
  readonly deploy: (ask: DeployAsk) => Asking<Taken>;
  readonly remove: (project: string) => Asking<{ readonly removed: string }>;
  readonly log: (read: ProjectLogRead) => Asking<LogTail>;
  /** Ends once `list` may say something it did not say when this last ended. */
  readonly changed: Effect.Effect<void>;
  readonly list: Effect.Effect<readonly Project[]>;
}

const noProjects = Effect.succeed(refused(409, NO_DOCKER));

/** The projects of a machine that runs none. */
export const NO_PROJECTS: Projects = {
  settle: () => noProjects,
  deploy: () => noProjects,
  remove: () => noProjects,
  log: () => noProjects,
  changed: Effect.never,
  list: Effect.succeed([]),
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
      writing: Semaphore.makeUnsafe(1),
      changes: yield* Queue.sliding<true>(1),
      moving: Semaphore.makeUnsafe(1),
    };

    const kepts = new Map<string, Kept>();

    const drop = (kept: Kept) => {
      if (kepts.get(kept.name) === kept) {
        Queue.offerUnsafe(shared.changes, true);
        kepts.delete(kept.name);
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

            const record =
              kept === undefined
                ? firstOf(spec, asked)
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
      Effect.map(secretsOf(places, kept.name), (secrets) =>
        reported(kept.record, {
          secrets,
          certificates: held,
          running: kept.isLiveUp,
        })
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
        const newest = lastAsked(kept.success.record).id;

        const usual = read.log === "app" ? (deployment.live ?? newest) : newest;

        const release = read.release ?? usual;

        const lines =
          releaseOf(kept.success.record, release) === undefined
            ? []
            : tailOf(yield* printed(read, release), read.lines);

        const around = {
          release,
          log: read.log,
          project: yield* shown(kept.success, yield* certificates),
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

    const given = Effect.provideContext(context);

    return {
      settle: (ask) => given(settle(ask)),
      deploy: (ask) => given(deploy(ask)),
      remove: (project) => given(remove(project)),
      log: (read) => given(log(read)),
      changed: Effect.asVoid(Queue.take(shared.changes)),
      list: given(list),
    } satisfies Projects;
  });
