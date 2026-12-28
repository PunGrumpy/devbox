import { Http } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import type { ProjectData, ProjectSpec } from "@devbox/machine/project.ts";
import { moment } from "@devbox/machine/signed.ts";
import { Effect, Option, Queue, Semaphore } from "effect";

import { orApart, together } from "../together.ts";
import {
  build,
  builtHere,
  builtOf,
  containersHere,
  containersOf,
  dockerAnswers,
  DockerError,
  keepRunning,
  newestOf,
  remove,
  removeImage,
  removeNetwork,
  sameImage,
  saidBy,
  start,
  volumesHere,
  volumesOf,
} from "./docker.ts";
import type { Container } from "./docker.ts";
import {
  buildDir,
  dropBuild,
  dropOldLogs,
  envOf,
  forgetProject,
  logFile,
  nowIso,
  readChecked,
  say,
  writeChecked,
  writeRecord,
} from "./files.ts";
import type { ProjectPlaces } from "./files.ts";
import { forgetKey, gitEnvOf } from "./keys.ts";
import { dropLeft, pulling, willPull } from "./pulled.ts";
import { atStep, builtFrom, nowFailed, nowLive, releaseOf } from "./record.ts";
import type { ProjectRecord } from "./record.ts";
import { stepOf } from "./steps.ts";
import type { Deploying } from "./steps.ts";
import { filedNow, proxiedHere, sendTo } from "./visitors.ts";
import { checkedAt, isDue, settledAt } from "./watch.ts";
import type { Checks } from "./watch.ts";

/**
 * How often devboxd looks at a project nobody asked anything of, or tries again after it could not. It
 * looks at them all at the same time, so they share what it reads.
 */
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

/** What docker and Caddy have for every project, read once for all that ask at the same time. */
export const seenHere = Effect.gen(function* () {
  const containers = yield* orApart(containersHere, containersOf);
  const volumes = yield* orApart(volumesHere, volumesOf);
  const built = yield* orApart(builtHere, builtOf);

  const everything = Effect.gen(function* () {
    return {
      containers: yield* containers,
      volumes: yield* volumes,
      proxied: yield* proxiedHere,
      built: yield* built,
    };
  });

  return {
    containers: yield* together(containers),
    everything: yield* together(everything),
  };
});

/** What every project devboxd keeps shares. A semaphore is held by one of them at a time. */
export interface Shared {
  readonly seen: Effect.Success<typeof seenHere>;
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
  /** The releases that would not stop. No step waits for them, and `tidy` goes on trying. */
  readonly stuck: Set<string>;
  /** Whether the live release's container ran at the last look. */
  isLiveUp: boolean;
  /** The volumes its folders are in, at the last look. */
  data: readonly ProjectData[];
  /** What the checks of its live release found. */
  checks: Checks;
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
  Effect.gen(function* () {
    const kept: Kept = {
      places,
      record,
      shared,
      nudge: yield* Queue.sliding<true>(1),
      name: record.name,
      passed: null,
      starts: 0,
      stuck: new Set(),
      isLiveUp: false,
      data: [],
      checks: { last: yield* readChecked(places, record.name), misses: 0 },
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

const nowChecked = (kept: Kept, checks: Checks) =>
  Effect.gen(function* () {
    const { last: before } = kept.checks;
    const { last } = checks;
    kept.checks = checks;

    if (last === null || last === before) {
      return;
    }

    yield* writeChecked(kept.places, kept.name, last).pipe(Effect.ignore);

    if (before !== null && before.watch.up !== last.watch.up) {
      yield* Queue.offer(kept.shared.changes, true);
    }
  });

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
    const { name } = kept;
    const seen = yield* kept.shared.seen.everything;
    const containers = yield* seen.containers(name);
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
    kept.data = yield* seen.volumes(name);

    if (kept.isLiveUp !== wasLiveUp) {
      yield* Queue.offer(kept.shared.changes, true);
    }

    const proxied = yield* seen.proxied(name);

    return {
      containers,
      seen: {
        built: yield* seen.built(name),
        running: up.flatMap(({ release }) =>
          kept.stuck.has(release) ? [] : [release]
        ),
        passed: stillPassed ? passed.release : null,
        isFiled: (yield* filedNow(kept.places, name)) === proxied,
        proxied,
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

    const building = Effect.gen(function* () {
      const of = known ?? (yield* newestOf(source, env, log, willPull(places)));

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
          willPull: willPull(places),
        },
        log
      );
    });

    yield* source.kind === "image" ? pulling(places, building) : building;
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

    if (!isLive && kept.starts > MAX_STARTS) {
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

const silent = ({ port }: ProjectSpec) => `nothing answered on port ${port}`;

const answered = ({ health }: ProjectSpec, status: number) =>
  `${health} answered ${status}`;

const checkIt = (kept: Kept, release: string) =>
  Effect.gen(function* () {
    const spec = yield* specOf(kept, release);
    let last = silent(spec);

    const until = (yield* moment).steady + CHECK_MS;

    while ((yield* moment).steady < until) {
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
        last = answered(spec, status.value);
      }

      yield* Effect.sleep(CHECK_EVERY_MS);
    }

    return yield* new DockerError({
      message: `${last} for ${CHECK_MS / 1000} seconds`,
    });
  });

const NO_ANSWER = "docker does not answer";

const metBy = (kept: Kept, live: string) =>
  Effect.gen(function* () {
    const spec = yield* specOf(kept, live);

    const containers = yield* kept.shared.seen.containers;

    const container = (yield* containers(kept.name)).find(
      ({ release }) => release === live
    );

    if (container?.running !== true) {
      return exitedOf(container);
    }

    return Option.match(yield* statusOf(container, spec), {
      onNone: () => silent(spec),
      onSome: (status) => (isWell(status) ? null : answered(spec, status)),
    });
  });

const isAtRest = ({ record: { deployment, leaving } }: Kept) =>
  deployment.next === null && !leaving;

const watchIt = (kept: Kept) =>
  Effect.gen(function* () {
    const { live } = kept.record.deployment;

    if (live === null || !isAtRest(kept)) {
      return;
    }

    const begun = yield* nowIso;

    if (!isDue(kept.checks, begun)) {
      return;
    }

    const met = yield* metBy(kept, live).pipe(Effect.option);

    const why = Option.isSome(met) ? met.value : NO_ANSWER;
    const isUnknown = Option.isNone(met) && (yield* dockerAnswers);

    if (!isUnknown && isAtRest(kept)) {
      yield* nowChecked(kept, checkedAt(kept.checks, why, begun));
    }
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
    yield* nowChecked(kept, settledAt(kept.checks, at));
  });

const act = (kept: Kept, step: Deploying) =>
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
        yield* removeImage(name, release);
      }
    }

    yield* dropOldLogs(places, record);
    yield* dropBuild(places, name);
    yield* dropLeft(places);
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
      yield* removeImage(name, release);
    }

    yield* removeNetwork(name);
    yield* dropLeft(places);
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

const stopStray = (kept: Kept, release: string) =>
  remove(kept.name, release).pipe(
    Effect.catch(({ message }) =>
      Effect.gen(function* () {
        const out = yield* Output;
        kept.stuck.add(release);
        yield* out.log(`devboxd: project ${kept.name}: ${message}`);
      })
    )
  );

const once = (kept: Kept) =>
  Effect.gen(function* () {
    if (kept.record.leaving) {
      yield* takenOff(kept);

      return "gone" as const;
    }

    const { containers, seen } = yield* look(kept);
    const { deployment } = kept.record;
    const step = stepOf(deployment, seen);

    if (step?.do === "stop") {
      yield* stopStray(kept, step.release);

      return "again" as const;
    }

    if (step === null) {
      yield* tidy(kept, containers, seen.built);

      return "rest" as const;
    }

    const { next } = deployment;

    if (next === null) {
      yield* act(kept, step);

      if (step.do !== "start") {
        return "again" as const;
      }

      yield* look(kept);

      return "rest" as const;
    }

    yield* change(kept, (record) => atStep(record, step));
    yield* act(kept, step).pipe(
      Effect.catch(({ message }) => giveUp(kept, next, message))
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
      yield* kept.busy.withPermit(watchIt(kept));
      const { steady } = yield* moment;

      yield* Queue.take(kept.nudge).pipe(
        Effect.timeoutOption(LOOK_MS - (steady % LOOK_MS))
      );
    }

    return went;
  });

/**
 * Keeps a project as its record says until it is removed: looks at the machine, does the one step
 * `stepOf` gives, and looks again, so a devboxd that stopped anywhere goes on from there. A step that
 * fails while a release is on its way gives that release up, even one that puts visitors back on the
 * live release, so no deploy waits for ever. A release that will not stop is said, and holds up
 * nothing. Any other step that fails is said, and tried again in `LOOK_MS`. A live release that exits
 * is docker's to start again. About once a minute, once nothing is left to do and no release is on
 * its way, it asks the live one its health path, as `ProjectWatch` says.
 */
export const keep = (kept: Kept) =>
  Effect.repeat(round(kept), { until: (went) => went === "gone" });
