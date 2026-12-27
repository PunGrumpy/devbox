import type { Engine, EngineVersion } from "@devbox/machine/database.ts";
import { Host } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import {
  BUILD_MS,
  digestOf,
  docker,
  DockerError,
  exists,
  labelled,
  networkOf,
  settleNetwork,
  settleProjectNetwork,
  untag,
} from "../deploy/docker.ts";
import type { WillPull } from "../deploy/docker.ts";

// WARNING: each tag names the Debian release too. PostgreSQL sorts text by the rules of its system's C library, and one that moves to another under a volume can no longer find rows by its indexes.
const IMAGES = {
  postgresql: { "18": "postgres:18-trixie", "19": "postgres:19-trixie" },
} as const satisfies Record<Engine, Record<EngineVersion, string>>;

const DATABASE_LABEL = "devbox.database";

const IMAGE_LABEL = "devbox.image";

const KIND_LABEL = "devbox.engine";

const STOP_SECONDS = 30;

const STOP_MS = 45_000;

const START_MS = 60_000;

const ANSWER_MS = 10_000;

/** The network every database starts on, which leads nowhere and lets none of them reach another. */
export const DATABASES_NETWORK = "devbox--databases";

/** The name of a database's one container. No project's can be the same, since a project's name starts with a letter or a digit. */
export const serverOf = (database: string) => `devbox--db-${database}`;

/** The volume a database's files are in. */
export const databaseVolumeOf = (database: string) => `devbox--db-${database}`;

/** Which server a database is. */
export interface Kind {
  readonly engine: Engine;
  readonly version: EngineVersion;
}

/** An engine and its version, as a volume's label holds them. */
export const kindOf = ({ engine, version }: Kind) => `${engine}-${version}`;

/** The server of a database, as docker has it now, and the image it runs. */
export const serverNow = (database: string) =>
  Effect.map(labelled(`${DATABASE_LABEL}=${database}`), ([container]) =>
    container === undefined
      ? null
      : { ...container, image: container.labels[IMAGE_LABEL] ?? "" }
  );

const DIGEST_AT = /^.*@sha256:/u;

/**
 * The name a database has its image under, so that no other database there, and nobody who clears
 * the engine's own tags, takes it away.
 */
export const databaseImageOf = (database: string, image: string) =>
  `devbox-db/${database}:${image.replace(DIGEST_AT, "")}`;

/** Whether the image `database` runs, or is about to, is on the machine. */
export const isHere = (database: string, image: string) =>
  exists(["image", "inspect", databaseImageOf(database, image)]);

/** Has `image`, a digest, on the machine for `database`. It runs in `pulling`. */
export const pull = (database: string, image: string, willPull: WillPull) =>
  Effect.gen(function* () {
    yield* willPull(image);
    yield* docker(["pull", image], BUILD_MS);
    yield* docker(["tag", image, databaseImageOf(database, image)]);
  });

/**
 * The digest of the newest image of `engine` at `version`, once it is on the machine for `database`.
 * It runs in `pulling`.
 */
export const findNewest = (
  database: string,
  { engine, version }: Kind,
  willPull: WillPull
) =>
  Effect.gen(function* () {
    const tag = IMAGES[engine][version];
    yield* willPull(tag);
    yield* docker(["pull", tag], BUILD_MS);
    const image = yield* digestOf(tag);

    if (image === undefined) {
      return yield* new DockerError({
        message: `docker did not say which ${tag} it pulled`,
      });
    }

    yield* docker(["tag", tag, databaseImageOf(database, image)]);

    return image;
  });

/** What kind of database the volume of `database` holds, as `kindOf` says it, or null where there is no volume. */
export const volumeKind = (database: string) =>
  Effect.gen(function* () {
    const volume = databaseVolumeOf(database);

    return (yield* exists(["volume", "inspect", volume]))
      ? yield* docker([
          "volume",
          "inspect",
          "--format",
          `{{index .Labels "${KIND_LABEL}"}}`,
          volume,
        ])
      : null;
  });

/** Takes a database's container off the machine, once it has written all it holds, and leaves its volume. */
export const takeDown = (database: string) =>
  Effect.gen(function* () {
    const name = serverOf(database);

    if (yield* exists(["container", "inspect", name])) {
      yield* docker(
        ["container", "stop", "--time", String(STOP_SECONDS), name],
        STOP_MS
      );
      yield* docker(["container", "rm", "--force", name], STOP_MS);
    }
  });

/** Takes a database's volume off the machine, and all that is in it. */
export const dropVolume = (database: string) =>
  Effect.gen(function* () {
    const volume = databaseVolumeOf(database);

    if (yield* exists(["volume", "inspect", volume])) {
      yield* docker(["volume", "rm", volume]);
    }
  });

const emptyVolume = (database: string, kind: string) =>
  Effect.andThen(
    dropVolume(database),
    docker([
      "volume",
      "create",
      "--label",
      `${DATABASE_LABEL}=${database}`,
      "--label",
      `${KIND_LABEL}=${kind}`,
      databaseVolumeOf(database),
    ])
  );

const IN_CONTAINER = "/run/devbox/password";

const withPassword = (file: string) => [
  "--mount",
  `type=bind,src=${file},dst=${IN_CONTAINER},readonly`,
  "--env",
  `POSTGRES_PASSWORD_FILE=${IN_CONTAINER}`,
];

/**
 * Starts a database's one server in a new container, in place of the one it had, on its volume. With
 * `password`, the file its owner's is in, the volume is a new and empty one. It gets no port of the
 * machine's and only the rights PostgreSQL's image needs to take its files and leave root. `keeps`
 * has docker start it again whenever it exits, which only the live image does.
 */
export const startServer = (
  {
    database,
    image,
    kind,
    password,
  }: {
    readonly database: string;
    readonly image: string;
    readonly kind: string;
    readonly password: string | null;
  },
  keeps: boolean
) =>
  Effect.gen(function* () {
    yield* settleNetwork(DATABASES_NETWORK, [
      "--internal",
      "--opt",
      "com.docker.network.bridge.enable_icc=false",
    ]);
    yield* takeDown(database);

    if (password !== null) {
      yield* emptyVolume(database, kind);
    } else if ((yield* volumeKind(database)) === null) {
      return yield* new DockerError({
        message: `its volume ${databaseVolumeOf(database)} is gone from this machine`,
      });
    }

    yield* docker(
      [
        "run",
        "--detach",
        "--pull",
        "never",
        "--name",
        serverOf(database),
        "--network",
        DATABASES_NETWORK,
        "--label",
        `${DATABASE_LABEL}=${database}`,
        "--label",
        `${IMAGE_LABEL}=${image}`,
        "--restart",
        keeps ? "unless-stopped" : "no",
        "--stop-timeout",
        String(STOP_SECONDS),
        "--security-opt",
        "no-new-privileges",
        "--pids-limit",
        "1024",
        "--shm-size",
        "256m",
        "--cap-drop",
        "ALL",
        ...["CHOWN", "DAC_OVERRIDE", "FOWNER", "SETGID", "SETUID"].flatMap(
          (right) => ["--cap-add", right]
        ),
        "--log-driver",
        "json-file",
        "--log-opt",
        "max-size=10m",
        "--log-opt",
        "max-file=3",
        "--mount",
        `type=volume,src=${databaseVolumeOf(database)},dst=/var/lib/postgresql`,
        ...(password === null ? [] : withPassword(password)),
        databaseImageOf(database, image),
      ],
      START_MS
    );
  });

const isProjects = (network: string) =>
  network.startsWith("devbox-") && !network.startsWith("devbox--");

/**
 * Has a database's server, which is on the networks in `on`, on the network of each of `projects`
 * and on no other project's.
 */
export const joinProjects = (
  database: string,
  on: readonly string[],
  projects: readonly string[]
) =>
  Effect.gen(function* () {
    const wanted = new Set(projects.map(networkOf));

    for (const network of on) {
      if (isProjects(network) && !wanted.has(network)) {
        yield* docker([
          "network",
          "disconnect",
          "--force",
          network,
          serverOf(database),
        ]);
      }
    }

    for (const project of projects) {
      if (!on.includes(networkOf(project))) {
        yield* settleProjectNetwork(project);
        yield* docker([
          "network",
          "connect",
          networkOf(project),
          serverOf(database),
        ]);
      }
    }
  });

/** Has docker start a database's server again whenever it exits, and at each boot. */
export const keepServer = (database: string) =>
  docker([
    "container",
    "update",
    "--restart",
    "unless-stopped",
    serverOf(database),
  ]);

/**
 * Whether a database's server takes connections. It is asked over TCP, since the image makes a new
 * database with a server of its own that listens on the socket alone and then goes away.
 */
export const isReady = (database: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      [
        "docker",
        "exec",
        serverOf(database),
        "pg_isready",
        "--quiet",
        "--host",
        "127.0.0.1",
      ],
      { timeoutMs: ANSWER_MS }
    );

    return ran.code === 0;
  });

/** Takes every image `database` has but `live` off the machine, unless something else there uses it. */
export const dropImages = (database: string, live: string | null) =>
  Effect.gen(function* () {
    const wanted = live === null ? null : databaseImageOf(database, live);

    const tags = yield* docker([
      "image",
      "ls",
      "--format",
      "{{.Tag}}",
      `devbox-db/${database}`,
    ]);

    for (const tag of tags.split("\n").filter((each) => each !== "")) {
      const image = `devbox-db/${database}:${tag}`;

      if (image !== wanted) {
        yield* untag(image);
      }
    }
  });
