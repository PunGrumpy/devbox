import { Output } from "@devbox/machine/output.ts";
import { moment } from "@devbox/machine/signed.ts";
import { Effect, Option, Queue, Semaphore } from "effect";

import { DockerError, reasonOf, saidIn } from "../deploy/docker.ts";
import type { Labelled } from "../deploy/docker.ts";
import { nowIso } from "../deploy/files.ts";
import { dropLeft, pulling, willPull } from "../deploy/pulled.ts";
import {
  dropImages,
  dropVolume,
  findNewest,
  isHere,
  isReady,
  joinProjects,
  keepServer,
  kindOf,
  pull,
  serverNow,
  serverOf,
  startServer,
  takeDown,
} from "./docker.ts";
import {
  beginAgain,
  dropRestore,
  restoreInto,
  settledOrigin,
} from "./dumps.ts";
import {
  forgetDatabase,
  passwordFile,
  writeDatabase,
  writePassword,
} from "./files.ts";
import type { DatabasePlaces } from "./files.ts";
import {
  atStep,
  foundAt,
  nowFailed,
  nowSettled,
  reachedBy,
  standingOf,
} from "./record.ts";
import type { DatabaseRecord } from "./record.ts";
import { stepOf } from "./steps.ts";
import type { Step } from "./steps.ts";

/** How often devboxd looks at a database nobody asked anything of, or tries again after it could not. */
export const LOOK_MS = 30_000;

/** How long a server has to take connections once its container runs. */
export const READY_MS = 120_000;

const READY_EVERY_MS = 1000;

/** How many times one ask starts its server before it is given up as one that keeps exiting. */
export const MAX_STARTS = 3;

const LAST_WORDS = 50;

interface Passed {
  readonly image: string;
  readonly startedAt: string;
}

/** What every database devboxd keeps shares. */
export interface Shared {
  /** Held while a database's record changes, so what is asked and what is done never interleave. */
  readonly writing: Semaphore.Semaphore;
  /** Holds one entry while a database changed and nobody was told. */
  readonly changes: Queue.Queue<true>;
}

/** One database devboxd keeps: what is written down of it, and what only devboxd's memory holds. */
export interface Kept {
  readonly places: DatabasePlaces;
  readonly name: string;
  record: DatabaseRecord;
  /** The container that took connections, told by when it started, since a restarted one has not. */
  passed: Passed | null;
  /** The container that has all of the dump it begins from, told as `passed` is. */
  restored: Passed | null;
  /** Whether a dump of it is made now, so nothing may stop its server. */
  dumping: boolean;
  /** How many times what was last asked started a server. */
  starts: number;
  /** Whether the live image's container ran at the last look. */
  isLiveUp: boolean;
  /** Whether it is all off the machine. */
  isGone: boolean;
  /** Wakes the database before its next look is due. */
  readonly nudge: Queue.Queue<true>;
  /** Held while devboxd looks at the database or changes the machine for it. */
  readonly busy: Semaphore.Semaphore;
  readonly shared: Shared;
}

/** `record` as devboxd takes it up, at its start or when someone makes the database. */
export const keptOf = (
  places: DatabasePlaces,
  record: DatabaseRecord,
  shared: Shared
) =>
  Effect.gen(function* () {
    const kept: Kept = {
      places,
      record,
      shared,
      name: record.name,
      passed: null,
      restored: null,
      dumping: false,
      starts: 0,
      isLiveUp: false,
      isGone: false,
      nudge: yield* Queue.sliding<true>(1),
      busy: Semaphore.makeUnsafe(1),
    };

    return kept;
  });

/** Writes down what `to` makes of a database's record, and has the hub told. */
export const change = (
  kept: Kept,
  to: (record: DatabaseRecord) => DatabaseRecord
) =>
  kept.shared.writing.withPermit(
    Effect.gen(function* () {
      const record = to(kept.record);
      yield* writeDatabase(kept.places, record);
      kept.record = record;
      yield* Queue.offer(kept.shared.changes, true);
    })
  );

const joined = (kept: Kept, server: Labelled) =>
  joinProjects(
    kept.name,
    Object.keys(server.addresses),
    reachedBy(kept.record)
  ).pipe(
    Effect.catch(({ message }) =>
      Effect.flatMap(Output, (out) =>
        out.log(
          `devboxd: database ${kept.name} is not on the networks of all its projects: ${message}`
        )
      )
    )
  );

const look = (kept: Kept) =>
  Effect.gen(function* () {
    const { live, next } = kept.record;
    const server = yield* serverNow(kept.name);
    const isUp = server?.running === true || server?.restarting === true;
    const running = server !== null && isUp ? server.image : null;

    const isSame = (seen: Passed | null) =>
      seen !== null &&
      running === seen.image &&
      server?.startedAt === seen.startedAt;

    const wasLiveUp = kept.isLiveUp;
    kept.isLiveUp = server?.running === true && running === live;

    if (kept.isLiveUp !== wasLiveUp) {
      yield* Queue.offer(kept.shared.changes, true);
    }

    if (server?.running === true) {
      yield* joined(kept, server);
    }

    const needed = [live, next].filter((image) => image !== null);

    return {
      running,
      here: yield* Effect.filter(needed, (image) => isHere(kept.name, image)),
      passed: isSame(kept.passed) ? running : null,
      restored: isSame(kept.restored) ? running : null,
    };
  });

const COMPLAINT = /\b(?:FATAL|PANIC|Error):.*$/u;

const lastWords = (kept: Kept) =>
  Effect.map(saidIn(serverOf(kept.name), LAST_WORDS), (said) => {
    const complaint = Option.getOrElse(said, () => "")
      .split("\n")
      .flatMap((line) => COMPLAINT.exec(line)?.[0] ?? [])
      .at(-1);

    return complaint === undefined
      ? ""
      : `: ${reasonOf({ code: 1, stderr: complaint, stdout: "" })}`;
  });

const exited = (kept: Kept, server: Labelled | null, when: string) =>
  server === null
    ? Effect.fail(new DockerError({ message: "the container went away" }))
    : Effect.flatMap(lastWords(kept), (words) =>
        Effect.fail(
          new DockerError({
            message: `the container exited with code ${server.exitCode} ${when}${words}`,
          })
        )
      );

const startIt = (kept: Kept, image: string, wipes: boolean) =>
  Effect.gen(function* () {
    const { name, places, record } = kept;
    const isAsked = standingOf(record).asked;
    kept.starts += isAsked ? 1 : 0;

    if (isAsked && kept.starts > MAX_STARTS) {
      return yield* exited(
        kept,
        yield* serverNow(name),
        `each of the ${MAX_STARTS} times it was started`
      );
    }

    if (wipes) {
      yield* beginAgain(places, name);
      yield* writePassword(places, name);
    }

    yield* startServer(
      {
        image,
        database: name,
        kind: kindOf(record),
        password: wipes ? passwordFile(places, name) : null,
      },
      image === record.live
    );
  });

const checkIt = (kept: Kept, image: string) =>
  Effect.gen(function* () {
    const until = (yield* moment).steady + READY_MS;

    while ((yield* moment).steady < until) {
      const server = yield* serverNow(kept.name);

      if (server?.running !== true) {
        return yield* exited(kept, server, "before it took connections");
      }

      if (yield* isReady(kept.name)) {
        kept.passed = { image, startedAt: server.startedAt };

        return;
      }

      yield* Effect.sleep(READY_EVERY_MS);
    }

    return yield* new DockerError({
      message: `it took no connections for ${READY_MS / 1000} seconds`,
    });
  });

const restoreIt = (kept: Kept) =>
  Effect.gen(function* () {
    const { passed, places, record } = kept;

    if (record.from !== null) {
      const from = yield* settledOrigin(places, record.from);
      yield* change(kept, (now) => ({ ...now, from }));
      yield* restoreInto(places, record.name, {
        from,
        version: record.version,
      });
    }

    kept.restored = passed;
  });

const settleOn = (kept: Kept) =>
  Effect.gen(function* () {
    yield* keepServer(kept.name);
    const at = yield* nowIso;
    yield* change(kept, (record) => nowSettled(record, at));
  });

const tidy = ({ name, places, record }: Kept) =>
  Effect.gen(function* () {
    yield* dropImages(name, record.live);
    yield* dropRestore(places, name);
    yield* dropLeft(places);
  });

const act = (kept: Kept, step: Step) =>
  Effect.gen(function* () {
    switch (step.do) {
      case "find": {
        const image = yield* pulling(
          kept.places,
          findNewest(kept.name, kept.record, willPull(kept.places))
        );

        return yield* change(kept, (record) => foundAt(record, image));
      }

      case "pull": {
        return yield* pulling(
          kept.places,
          pull(kept.name, step.image, willPull(kept.places))
        );
      }

      case "stop": {
        return yield* takeDown(kept.name);
      }

      case "start": {
        return yield* startIt(kept, step.image, step.wipes);
      }

      case "check": {
        return yield* checkIt(kept, step.image);
      }

      case "restore": {
        return yield* restoreIt(kept);
      }

      case "settle": {
        return yield* settleOn(kept);
      }

      default: {
        return step satisfies never;
      }
    }
  });

const takenOff = (kept: Kept) =>
  Effect.gen(function* () {
    const { name, places, record } = kept;

    if (kept.isGone) {
      return;
    }

    yield* takeDown(name);

    if (record.fresh) {
      yield* dropVolume(name);
    }

    yield* dropImages(name, null);
    yield* dropRestore(places, name);
    yield* dropLeft(places);
    yield* forgetDatabase(places, name);
    kept.isGone = true;
  });

/**
 * Takes a database off the machine: its container, image, password and record, in that order, so one
 * that was cut off is still written down and is taken off by `keep`. Its volume stays, since nothing
 * can make what is in it again, unless the database never worked and nobody could put anything there.
 */
export const takeOff = (kept: Kept) => kept.busy.withPermit(takenOff(kept));

const once = (kept: Kept) =>
  Effect.gen(function* () {
    if (kept.record.leaving) {
      yield* takenOff(kept);

      return "gone" as const;
    }

    const standing = standingOf(kept.record);
    const step = stepOf(standing, yield* look(kept));

    if (step === null) {
      yield* tidy(kept);

      return "rest" as const;
    }

    if (!standing.asked) {
      yield* act(kept, step);

      if (step.do !== "start") {
        return "again" as const;
      }

      yield* look(kept);

      return "rest" as const;
    }

    yield* change(kept, (record) => atStep(record, step));
    yield* act(kept, step).pipe(
      Effect.catch(({ message }) =>
        Effect.flatMap(nowIso, (at) =>
          change(kept, (record) => nowFailed(record, at, message))
        )
      )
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
            out.log(`devboxd: database ${kept.name}: ${message}`),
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
 * Keeps a database as its record says until it is removed: looks at the machine, does the one step
 * `stepOf` gives, and looks again, so a devboxd that stopped anywhere goes on from there. A step that
 * fails while something asked is on its way gives that up, and the image from before starts again.
 * Any other that fails is said, and tried again in `LOOK_MS`. A live server that exits is docker's to
 * start again. At each look the server also joins the networks of the projects that reach it, since a
 * new container is on none.
 */
export const keep = (kept: Kept) =>
  Effect.repeat(round(kept), { until: (went) => went === "gone" });
