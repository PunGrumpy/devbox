import path from "node:path";

import { exists } from "@devbox/machine/paths.ts";
import { PROJECT_UNWRITTEN } from "@devbox/machine/project.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { DateTime, Effect, FileSystem, Option, Schema } from "effect";

import { DockerError } from "./docker.ts";
import { nameIn, readEnv } from "./env-lines.ts";
import { ProjectRecordJson } from "./record.ts";
import type { ProjectRecord } from "./record.ts";
import { CheckedJson } from "./watch.ts";
import type { Checked } from "./watch.ts";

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

const watchFile = ({ state }: ProjectPlaces, project: string) =>
  path.join(state, "watch", `${project}.json`);

/** What the deploy of `release` said, in order. */
export const logFile = (
  places: ProjectPlaces,
  project: string,
  release: string
) => path.join(logsDir(places, project), `${release}.log`);

/** Where a private repo of `project` is fetched to be built. */
export const buildDir = ({ state }: ProjectPlaces, project: string) =>
  path.join(state, "build", project);

/** The env file of `project`, which a person writes here or, a value at a time, from the hub's page. */
export const envFile = ({ etc }: ProjectPlaces, project: string) =>
  path.join(etc, "projects", `${project}.env`);

const readText = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const bytes = yield* fs.readFile(file);

    return yield* Effect.try(() =>
      new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    );
  });

const restOf = (more: number) =>
  more === 1
    ? ". 1 more line cannot be read either"
    : `. ${more} more lines cannot be read either`;

/**
 * The env file of `project`, or null while it has none. It fails on a line docker would not take,
 * by its number and what is wrong with it, since docker would say the line, which holds a secret.
 */
export const envOf = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = envFile(places, project);

    const isThere = yield* exists(file);

    if (!isThere) {
      return null;
    }

    const bytes = yield* fs
      .readFile(file)
      .pipe(
        Effect.mapError(
          () => new DockerError({ message: `devboxd cannot read ${file}` })
        )
      );

    const [first, ...others] = readEnv(bytes).wrong;

    if (first !== undefined) {
      const rest = others.length === 0 ? "" : restOf(others.length);

      return yield* new DockerError({
        message: `line ${first.line} of ${file} is not NAME=value: it ${first.why}${rest}`,
      });
    }

    return file;
  });

const MOST_UNREAD = 5;

/**
 * What a report says of the env file of `project`: the names it sets, and the first lines devboxd
 * cannot read, where there are any.
 */
export const secretsOf = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const bytes = yield* fs
      .readFile(envFile(places, project))
      .pipe(Effect.orElseSucceed(() => new Uint8Array()));

    const { names, wrong } = readEnv(bytes);

    if (wrong.length === 0) {
      return { secrets: names };
    }

    const first = wrong.slice(0, MOST_UNREAD);

    return {
      secrets: names,
      unreadLines: { first, more: wrong.length - first.length },
    };
  });

/** Every value the env file of `project` gives `name`. */
export const valuesOf = (
  places: ProjectPlaces,
  project: string,
  name: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = envFile(places, project);
    const text = (yield* fs.exists(file)) ? yield* readText(file) : "";

    return text
      .split("\n")
      .filter((line) => nameIn(line) === name)
      .map((line) => line.slice(line.indexOf("=") + 1));
  });

/**
 * Sets `name` in the env file of `project` to `value`, or takes it out where that is null. Every
 * other line stays as it is, and so does the file's mode, `0600` for a new one. It fails on a file
 * that is not text, whose other values it would change.
 */
export const writeSecret = (
  places: ProjectPlaces,
  project: string,
  name: string,
  value: string | null
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = envFile(places, project);

    const text = (yield* fs.exists(file)) ? yield* readText(file) : "";
    const lines = text === "" ? [] : text.replace(/\n$/u, "").split("\n");
    const others = lines.filter((line) => nameIn(line) !== name);
    const at = lines.findIndex((line) => nameIn(line) === name);

    const next = others.toSpliced(
      at === -1 ? others.length : at,
      0,
      ...(value === null ? [] : [`${name}=${value}`])
    );

    yield* writeWhole(
      file,
      next.map((line) => `${line}\n`).join(""),
      Option.some(0o600)
    );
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

/**
 * Every record in `dir`, each a JSON file `schema` reads, and the names of the files that hold none
 * devboxd can read.
 */
export const recordsIn = <A>(dir: string, schema: Schema.Codec<A, string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const names = yield* fs
      .readDirectory(dir)
      .pipe(Effect.orElseSucceed(() => []));

    const files = names.filter((name) => name.endsWith(".json"));

    const read = yield* Effect.forEach(files, (file) =>
      fs.readFileString(path.join(dir, file)).pipe(
        Effect.option,
        Effect.map((text) => ({
          file,
          record: Option.flatMap(text, Schema.decodeUnknownOption(schema)),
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

/** Every project written down, and the names of the files that hold none devboxd can read. */
export const readRecords = (places: ProjectPlaces) =>
  recordsIn(projectsDir(places), ProjectRecordJson);

/** What the checks of `project` found before, or null where its file is missing or holds nothing devboxd can read. */
export const readChecked = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(watchFile(places, project))
      .pipe(Effect.option);

    return Option.getOrNull(
      Option.flatMap(text, Schema.decodeUnknownOption(CheckedJson))
    );
  });

/** Writes down what the checks of `project` found, apart from its record. */
export const writeChecked = (
  places: ProjectPlaces,
  project: string,
  checked: Checked
) =>
  writeWhole(
    watchFile(places, project),
    `${Schema.encodeSync(CheckedJson)(checked)}\n`,
    Option.some(0o600)
  );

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

/** Takes away the code of a private repo that a build which was cut off left. */
export const dropBuild = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(buildDir(places, project), {
      recursive: true,
      force: true,
    });
  }).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not remove its build" })
    )
  );

/** Forgets a project, its logs and checks first, so one that was cut off is still found and removed again. */
export const forgetProject = (places: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* dropBuild(places, project);
    yield* fs.remove(logsDir(places, project), {
      recursive: true,
      force: true,
    });
    yield* fs.remove(watchFile(places, project), { force: true });
    yield* fs.remove(recordFile(places, project), { force: true });
  }).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not remove its files" })
    )
  );
