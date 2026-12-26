import path from "node:path";

import { PROJECT_UNWRITTEN } from "@devbox/machine/project.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { DateTime, Effect, FileSystem, Option, Schema } from "effect";

import { DockerError } from "./docker.ts";
import { ProjectRecordJson } from "./record.ts";
import type { ProjectRecord } from "./record.ts";

/** The ports of the machine's that visitors come in at. */
export interface VisitorPorts {
  readonly http: number;
  readonly https: number;
}

export const VISITOR_PORTS: VisitorPorts = { http: 80, https: 443 };

/** Where devboxd keeps the projects it runs, and where their visitors come in. */
export interface ProjectPlaces {
  readonly etc: string;
  readonly state: string;
  readonly ports: VisitorPorts;
}

const projectsDir = ({ state }: ProjectPlaces) => path.join(state, "projects");

const recordFile = (places: ProjectPlaces, project: string) =>
  path.join(projectsDir(places), `${project}.json`);

const logsDir = (places: ProjectPlaces, project: string) =>
  path.join(projectsDir(places), project);

/** What the deploy of `release` said, in order. */
export const logFile = (
  places: ProjectPlaces,
  project: string,
  release: string
) => path.join(logsDir(places, project), `${release}.log`);

/** The env file of `project`, which a person writes on the machine and no hub reads or changes. */
export const envFile = ({ etc }: ProjectPlaces, project: string) =>
  path.join(etc, "projects", `${project}.env`);

const COMMENT = /^\s*(?:#.*)?$/u;

const NAMED = /^\s*(?<name>[A-Za-z_][A-Za-z0-9_]*)=/u;

const namesIn = (text: string) => {
  const lines = text
    .split("\n")
    .map((line, i) => ({
      at: i + 1,
      isBlank: COMMENT.test(line),
      name: NAMED.exec(line)?.groups?.name,
    }))
    .filter(({ isBlank }) => !isBlank);

  return {
    names: lines.flatMap(({ name }) => name ?? []),
    wrong: lines.find(({ name }) => name === undefined)?.at ?? null,
  };
};

/**
 * The env file of `project`, or null while it has none. It fails on a line docker would not take,
 * by its number alone, since docker would say the line, which holds a secret.
 */
export const envOf = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = envFile(places, project);

    const isThere = yield* fs
      .exists(file)
      .pipe(Effect.orElseSucceed(() => false));

    if (!isThere) {
      return null;
    }

    const text = yield* fs.readFile(file).pipe(
      Effect.flatMap((bytes) =>
        Effect.try(() =>
          new TextDecoder("utf-8", { fatal: true }).decode(bytes)
        )
      ),
      Effect.mapError(
        () =>
          new DockerError({ message: `devboxd cannot read ${file} as text` })
      )
    );

    const { wrong } = namesIn(text);

    if (wrong !== null) {
      return yield* new DockerError({
        message: `line ${wrong} of ${file} is not NAME=value`,
      });
    }

    return file;
  });

/** The names the env file of `project` sets, and none where a line of it is not `NAME=value`. */
export const secretsOf = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(envFile(places, project))
      .pipe(Effect.orElseSucceed(() => ""));

    const { names, wrong } = namesIn(text);

    return wrong === null ? names : [];
  });

/** Now, as an ISO time. */
export const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

/** Writes a project down, whole or not at all. */
export const writeRecord = (places: ProjectPlaces, record: ProjectRecord) =>
  writeWhole(
    recordFile(places, record.name),
    `${Schema.encodeSync(ProjectRecordJson)(record)}\n`,
    Option.some(0o600)
  ).pipe(
    Effect.mapError(() => new DockerError({ message: PROJECT_UNWRITTEN }))
  );

/** Every project written down, and the names of the files that hold none devboxd can read. */
export const readRecords = (places: ProjectPlaces) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = projectsDir(places);

    const names = yield* fs
      .readDirectory(dir)
      .pipe(Effect.orElseSucceed(() => []));

    const files = names.filter((name) => name.endsWith(".json"));

    const read = yield* Effect.forEach(files, (file) =>
      fs.readFileString(path.join(dir, file)).pipe(
        Effect.option,
        Effect.map((text) => ({
          file,
          record: Option.flatMap(
            text,
            Schema.decodeUnknownOption(ProjectRecordJson)
          ),
        }))
      )
    );

    return {
      records: read.flatMap(({ record }) => Option.toArray(record)),
      unread: read.flatMap(({ file, record }) =>
        Option.isNone(record) ? [file] : []
      ),
    };
  });

/** Adds `text` to what the deploy of `release` said. */
export const say = (
  places: ProjectPlaces,
  project: string,
  release: string,
  text: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = logFile(places, project, release);
    yield* fs.makeDirectory(path.dirname(file), {
      recursive: true,
      mode: 0o700,
    });
    yield* fs.writeFileString(file, text, { flag: "a", mode: 0o600 });
  }).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not write its log" })
    )
  );

/** Takes away the logs of releases `record` no longer holds. */
export const dropOldLogs = (places: ProjectPlaces, record: ProjectRecord) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = logsDir(places, record.name);
    const known = new Set(record.releases.map(({ id }) => `${id}.log`));

    const logs = yield* fs
      .readDirectory(dir)
      .pipe(Effect.orElseSucceed(() => []));

    for (const log of logs) {
      if (!known.has(log)) {
        yield* fs.remove(path.join(dir, log), { force: true });
      }
    }
  }).pipe(Effect.ignore);

/** Forgets a project, its logs first, so one that was cut off is still found and removed again. */
export const forgetProject = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(logsDir(places, project), {
      recursive: true,
      force: true,
    });
    yield* fs.remove(recordFile(places, project), { force: true });
  }).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not remove its files" })
    )
  );
