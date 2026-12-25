import { Http } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import type { ProjectData, ProjectSpec } from "@devbox/machine/project.ts";
import { Clock, Effect, Option, Queue, Semaphore } from "effect";

import {
  build,
  builtOf,
  containersOf,
  DockerError,
  dropTag,
  keepRunning,
  newestOf,
  remove,
  removeImage,
  removeNetwork,
  sameImage,
  saidBy,
  start,
  volumesOf,
} from "./docker.ts";
import type { Container } from "./docker.ts";
import {
  buildDir,
  dropOldLogs,
  envOf,
  forgetProject,
  logFile,
  nowIso,
  say,
  writeRecord,
} from "./files.ts";
import type { ProjectPlaces } from "./files.ts";
import { forgetKey, gitEnvOf } from "./keys.ts";
import { atStep, builtFrom, nowFailed, nowLive, releaseOf } from "./record.ts";
import type { ProjectRecord } from "./record.ts";
import { stepOf } from "./steps.ts";
import type { Step } from "./steps.ts";
import { proxiedNow, sendTo } from "./visitors.ts";

/** How often devboxd looks at a project nobody asked anything of, or tries again after it could not. */
export const LOOK_MS = 30_000;

/** How long a release has to answer its health path once its container runs. */
export const CHECK_MS = 60_000;

/** How often devboxd asks it. */
export const CHECK_EVERY_MS = 1000;

const ANSWER_MS = 5000;

/** How many times one deploy starts its release before it is given up as one that keeps exiting. */
export const MAX_STARTS = 3;

const LAST_WORDS = 100;

interface Passed {
  readonly release: string;
  readonly startedAt: string;
}

/** What every project devboxd keeps shares, held by one of them at a time. */
export interface Shared {
  /** Held while a project's record changes, so what is asked and what is done never interleave. */
  readonly writing: Semaphore.Semaphore;
  /** Held while a project's visitors move, since Caddy loads every project's site together. */
  readonly moving: Semaphore.Semaphore;
  /** Holds one entry while a project changed and nobody was told. */
  readonly changes: Queue.Queue<true>;
}

/** One project devboxd keeps: what is written down of it, and what only devboxd's memory holds. */
export interface Kept {
  readonly places: ProjectPlaces;
  readonly name: string;
  record: ProjectRecord;
  /** The container that passed its check, told by when it started, since a restarted one has not. */
  passed: Passed | null;
  /** How many times this deploy started its release. */
  starts: number;
  /** Whether the live release's container ran at the last look. */
  isLiveUp: boolean;
  /** The volumes its folders are in, at the last look. */
  data: readonly ProjectData[];
  /** Whether it is all off the machine. */
  isGone: boolean;
  /** Wakes the project before its next look is due. */
  readonly nudge: Queue.Queue<true>;
  /** Held while devboxd looks at the project or changes the machine for it. */
  readonly busy: Semaphore.Semaphore;
  readonly shared: Shared;
}

/** `record` as devboxd takes it up, at its start or when someone sets the project up. */
export const keptOf = (
  places: ProjectPlaces,
  record: ProjectRecord,
  shared: Shared
) =>
  Effect.map(Queue.sliding<true>(1), (nudge) => {
    const kept: Kept = {
      nudge,
      places,
      record,
      shared,
      name: record.name,
      passed: null,
      starts: 0,
      isLiveUp: false,
      data: [],
      isGone: false,
      busy: Semaphore.makeUnsafe(1),
    };

    return kept;
  });

const change = (kept: Kept, to: (record: ProjectRecord) => ProjectRecord) =>
  kept.shared.writing.withPermit(
    Effect.gen(function* () {
      const record = to(kept.record);
      yield* writeRecord(kept.places, record);
      kept.record = record;
      yield* Queue.offer(kept.shared.changes, true);
    })
  );

const specOf = (kept: Kept, release: string) =>
  Option.match(Option.fromUndefinedOr(releaseOf(kept.record, release)), {
    onNone: () =>
      Effect.fail(
        new DockerError({ message: "devboxd holds no such release" })
      ),
    onSome: ({ spec }) => Effect.succeed(spec),
  });

const look = (kept: Kept) =>
  Effect.gen(function* () {
    const { live } = kept.record.deployment;
    const containers = yield* containersOf(kept.name);
    const up = containers.filter((each) => each.running || each.restarting);
    const { passed } = kept;

    const stillPassed =
      passed !== null &&
      up.some(
        ({ release, startedAt }) =>
          release === passed.release && startedAt === passed.startedAt
      );

    const wasLiveUp = kept.isLiveUp;
    kept.isLiveUp = up.some(
      ({ release, running }) => running && release === live
    );
    kept.data = yield* volumesOf(kept.name);

    if (kept.isLiveUp !== wasLiveUp) {
      yield* Queue.offer(kept.shared.changes, true);
    }

    return {
      containers,
      seen: {
        built: yield* builtOf(kept.name),
        running: up.map(({ release }) => release),
        proxied: yield* proxiedNow(kept.name),
        passed: stillPassed ? passed.release : null,
      },
    };
  });

const buildIt = (kept: Kept, release: string) =>
  Effect.gen(function* () {
    const { name, places } = kept;
    const { source } = yield* specOf(kept, release);
    const log = logFile(places, name, release);
    const back = releaseOf(kept.record, release)?.back ?? null;
    const known = releaseOf(kept.record, release)?.of ?? null;

    if (back !== null && (yield* builtOf(name)).includes(back)) {
      yield* say(places, name, release, `Going back to release ${back}\n`);

      return yield* sameImage(name, back, release);
    }

    yield* say(places, name, release, "");
    const env = yield* gitEnvOf(places, name, source);

    const { brought, of } =
      known === null
        ? yield* newestOf(source, env, log)
        : { brought: null, of: known };

    if (known === null) {
      yield* change(kept, (record) => builtFrom(record, release, of));
    }

    yield* say(places, name, release, `Building ${of}\n`);
    yield* build(
      {
        env,
        of,
        release,
        source,
        dir: buildDir(places, name),
        project: name,
      },
      log
    );

    if (brought !== null) {
      yield* dropTag(brought);
    }
  });

const exitedOf = (container: Container | undefined) =>
  container === undefined
    ? "the container went away"
    : `the container exited with code ${container.exitCode}`;

const startIt = (kept: Kept, release: string) =>
  Effect.gen(function* () {
    const { name, places, record } = kept;
    const { data, port } = yield* specOf(kept, release);
    const isLive = release === record.deployment.live;
    kept.starts += isLive ? 0 : 1;

    if (kept.starts > MAX_STARTS) {
      const last = (yield* containersOf(name)).find(
        (each) => each.release === release
      );

      return yield* new DockerError({
        message: `${exitedOf(last)} each of the ${MAX_STARTS} times it was started`,
      });
    }

    const env = yield* envOf(places, name);
    yield* start({ data, env, port, release, project: name }, isLive);
  });

const statusOf = ({ address }: Container, { health, port }: ProjectSpec) =>
  Effect.gen(function* () {
    const http = yield* Http;

    const answer = yield* http.request(
      `http://${address}:${port}${health}`,
      { method: "GET" },
      ANSWER_MS
    );

    return Option.map(answer, ({ status }) => status);
  });

const isWell = (status: number) => status >= 200 && status < 400;

const checkIt = (kept: Kept, release: string) =>
  Effect.gen(function* () {
    const spec = yield* specOf(kept, release);
    let last = `nothing answered on port ${spec.port}`;

    const until = (yield* Clock.currentTimeMillis) + CHECK_MS;

    while ((yield* Clock.currentTimeMillis) < until) {
      const container = (yield* containersOf(kept.name)).find(
        (each) => each.release === release
      );

      if (container?.running !== true) {
        return yield* new DockerError({
          message: `${exitedOf(container)} before it answered`,
        });
      }

      const status = yield* statusOf(container, spec);

      if (Option.exists(status, isWell)) {
        kept.passed = { release, startedAt: container.startedAt };

        return;
      }

      if (Option.isSome(status)) {
        last = `${spec.health} answered ${status.value}`;
      }

      yield* Effect.sleep(CHECK_EVERY_MS);
    }

    return yield* new DockerError({
      message: `${last} for ${CHECK_MS / 1000} seconds`,
    });
  });

const sendVisitors = (
  { name, places, shared }: Kept,
  to: Parameters<typeof sendTo>[2]
) => shared.moving.withPermit(sendTo(places, name, to));

const switchTo = (kept: Kept, release: string | null) =>
  Effect.gen(function* () {
    const to =
      release === null ? null : { release, spec: yield* specOf(kept, release) };

    yield* sendVisitors(kept, to);
  });

const settleOn = (kept: Kept, release: string) =>
  Effect.gen(function* () {
    yield* keepRunning(kept.name, release);
    const at = yield* nowIso;
    yield* change(kept, (record) => nowLive(record, at));
  });

const act = (kept: Kept, step: Step) =>
  Effect.gen(function* () {
    switch (step.do) {
      case "build": {
        return yield* buildIt(kept, step.release);
      }

      case "start": {
        return yield* startIt(kept, step.release);
      }

      case "check": {
        return yield* checkIt(kept, step.release);
      }

      case "switch": {
        return yield* switchTo(kept, step.release);
      }

      case "settle": {
        return yield* settleOn(kept, step.release);
      }

      case "stop": {
        return yield* remove(kept.name, step.release);
      }

      default: {
        return step satisfies never;
      }
    }
  });

const giveUp = (kept: Kept, release: string, why: string) =>
  Effect.gen(function* () {
    const { name, places } = kept;
    const at = yield* nowIso;
    const said = yield* saidBy(name, release, LAST_WORDS);

    const words = Option.match(said, {
      onNone: () => "",
      onSome: (text) => `The container's last lines:\n${text}\n`,
    });

    yield* say(places, name, release, `\n${words}Failed: ${why}\n`).pipe(
      Effect.ignore
    );
    yield* change(kept, (record) => nowFailed(record, at, why));
  });

const tidy = (
  kept: Kept,
  containers: readonly Container[],
  images: readonly string[]
) =>
  Effect.gen(function* () {
    const { name, places, record } = kept;
    const { live } = record.deployment;
    const wanted = new Set([live, record.deployment.kept]);

    for (const { release } of containers) {
      if (release !== live) {
        yield* remove(name, release);
      }
    }

    for (const release of images) {
      if (!wanted.has(release)) {
        yield* removeImage(
          name,
          release,
          releaseOf(record, release)?.of ?? null
        );
      }
    }

    yield* dropOldLogs(places, record);
  });

const takenOff = (kept: Kept) =>
  Effect.gen(function* () {
    const { name, places } = kept;

    if (kept.isGone) {
      return;
    }

    yield* sendVisitors(kept, null);

    for (const { release } of yield* containersOf(name)) {
      yield* remove(name, release);
    }

    for (const release of yield* builtOf(name)) {
      yield* removeImage(
        name,
        release,
        releaseOf(kept.record, release)?.of ?? null
      );
    }

    yield* removeNetwork(name);
    yield* forgetKey(places, name);
    yield* forgetProject(places, name);
    kept.isGone = true;
  });

/**
 * Takes a project off the machine: its visitors, containers, images, network, logs and record, in
 * that order, so one that was cut off is still written down and is taken off by `keep`. Its env file
 * and the volumes of its folders stay, since nothing can make them again.
 */
export const takeOff = (kept: Kept) => kept.busy.withPermit(takenOff(kept));

const once = (kept: Kept) =>
  Effect.gen(function* () {
    if (kept.record.leaving) {
      yield* takenOff(kept);

      return "gone" as const;
    }

    const { containers, seen } = yield* look(kept);
    const { deployment } = kept.record;
    const step = stepOf(deployment, seen);

    if (step === null) {
      yield* tidy(kept, containers, seen.built);

      return "rest" as const;
    }

    const { release } = step;

    if (release === null || release !== deployment.next) {
      yield* act(kept, step);

      return step.do === "start" ? ("rest" as const) : ("again" as const);
    }

    yield* change(kept, (record) => atStep(record, step));
    yield* act(kept, step).pipe(
      Effect.catch(({ message }) => giveUp(kept, release, message))
    );

    return "again" as const;
  });

const round = (kept: Kept) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const went = yield* kept.busy
      .withPermit(once(kept))
      .pipe(
        Effect.catch(({ message }) =>
          Effect.as(
            out.log(`devboxd: project ${kept.name}: ${message}`),
            "rest" as const
          )
        )
      );

    if (went === "rest") {
      yield* Queue.take(kept.nudge).pipe(Effect.timeoutOption(LOOK_MS));
    }

    return went;
  });

/**
 * Keeps a project as its record says until it is removed: looks at the machine, does the one step
 * `stepOf` gives, and looks again, so a devboxd that stopped anywhere goes on from there. A step for
 * the release on its way that fails gives that release up. Any other that fails is said, and tried
 * again in `LOOK_MS`. A live release that exits is docker's to start again.
 */
export const keep = (kept: Kept) =>
  Effect.repeat(round(kept), { until: (went) => went === "gone" });
