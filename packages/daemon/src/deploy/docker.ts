import { createHash } from "node:crypto";

import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { isSshRepo, WANTS_KEY } from "@devbox/machine/project.ts";
import type { ProjectData, ProjectSource } from "@devbox/machine/project.ts";
import { Context, Effect, FileSystem, Option, Schema, Semaphore } from "effect";

import { redactLines } from "../redact.ts";
import { containerOf, PROXY } from "./proxy.ts";

/** Something docker or git did not do, and why, in words a page can show. */
export class DockerError extends Schema.TaggedError<DockerError>()(
  "DockerError",
  { message: Schema.String }
) {}

const ASK_MS = 15_000;

/** How long a pull or a build may take. */
export const BUILD_MS = 30 * 60_000;

const STOP_SECONDS = 10;

const STOP_MS = 30_000;

const REASON_CHARS = 300;

const PROJECT_LABEL = "devbox.project";

const RELEASE_LABEL = "devbox.release";

const DATA_LABEL = "devbox.data";

/** What git is given in its environment. */
export type GitEnv = Readonly<Record<string, string>>;

/** The network a project's containers are on, with `PROXY` and no other project. */
export const networkOf = (project: string) => `devbox-${project}`;

/** The volume that holds the folder `at` of a project's containers. */
export const volumeOf = (project: string, at: string) =>
  `devbox-${project}-data-${createHash("sha256").update(at).digest("hex").slice(0, 8)}`;

/** The image of a release, whatever it came from. */
export const imageOf = (project: string, release: string) =>
  `devbox/${project}:${release}`;

/** Why a command failed, as its own output says it, without its secrets. */
export const reasonOf = ({ code, stderr }: Ran) => {
  if (code === TIMED_OUT) {
    return "it did not finish in time";
  }

  const said = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

  const line =
    said.find((each) => /error|denied|fatal/iu.test(each)) ?? said[0];

  const [shown = ""] = redactLines(
    [{ text: line ?? `exit ${code}`, opensBefore: false }],
    false
  );

  return shown.slice(0, REASON_CHARS);
};

/** Has git fail where it would ask for a login. */
export const NO_PROMPT = { GIT_TERMINAL_PROMPT: "0" } satisfies GitEnv;

// WARNING: docker build runs git in the folder it builds, and a repo can hold files that make that folder a git directory whose config runs a command as root, so git must find none there.
const NO_GIT_DIR = { ...NO_PROMPT, GIT_DIR: "/dev/null" } satisfies GitEnv;

const asked = (
  argv: readonly string[],
  timeoutMs = ASK_MS,
  env: GitEnv = NO_PROMPT
) => Effect.flatMap(Host, (host) => host.run(argv, { env, timeoutMs }));

/** What `docker` prints for `args`, or why it failed. */
export const docker = (args: readonly string[], timeoutMs = ASK_MS) =>
  Effect.flatMap(asked(["docker", ...args], timeoutMs), (ran) =>
    ran.code === 0
      ? Effect.succeed(ran.stdout.trim())
      : Effect.fail(new DockerError({ message: reasonOf(ran) }))
  );

/** Whether docker answers here. */
export const dockerAnswers = Effect.map(
  asked(["docker", "version", "--format", "{{.Server.Version}}"]),
  ({ code }) => code === 0
);

const APPENDING = 'log="$1"; shift; exec "$@" >>"$log" 2>&1';

// WARNING: the limit is on what the command writes to any one file, so a build that never stops talking fails before it fills the disk. git writes a repo's own files, so it goes without.
const LIMITED = `ulimit -f 131072; ${APPENDING}`;

const logged = (
  log: string,
  argv: readonly string[],
  timeoutMs: number,
  env: GitEnv = NO_PROMPT
) =>
  Effect.flatMap(Host, (host) =>
    host.run(
      [
        "/bin/sh",
        "-c",
        argv[0] === "git" ? APPENDING : LIMITED,
        "devbox-deploy",
        log,
        ...argv,
      ],
      { timeoutMs, env: { ...env, BUILDKIT_PROGRESS: "plain" } }
    )
  );

const orWhy = (ran: Ran, why: string) =>
  ran.code === 0
    ? Effect.void
    : Effect.fail(
        new DockerError({
          message:
            ran.code === TIMED_OUT
              ? `${why} in time`
              : `${why}. The log says why`,
        })
      );

const gitUrl = (url: string) => (url.endsWith(".git") ? url : `${url}.git`);

const repoOf = (image: string) => {
  const [named = ""] = image.split("@");
  const tag = named.indexOf(":", named.lastIndexOf("/") + 1);
  const repo = tag === -1 ? named : named.slice(0, tag);

  return repo.replace(/^docker\.io\//u, "").replace(/^library\//u, "");
};

const COMMIT = /^[0-9a-f]{40,64}$/u;

const DIGEST = /@sha256:[0-9a-f]{64}$/u;

type Repo = Extract<ProjectSource, { readonly kind: "repo" }>;

// WARNING: ls-remote also lists each ref that ends in the one asked for, such as refs/heads/a/refs/heads/main, which whoever can make a branch can make.
const commitAt = (ref: string, printed: string) =>
  printed
    .split("\n")
    .map((line) => line.split("\t"))
    .find(([commit = "", name]) => name === ref && COMMIT.test(commit))?.[0];

/** The commit the branch of `source` is at, read with `env`. */
export const headOf = (source: Repo, env: GitEnv) =>
  Effect.gen(function* () {
    const ref = `refs/heads/${source.branch}`;

    const ran = yield* asked(
      [
        "git",
        "-c",
        "credential.helper=",
        "ls-remote",
        "--exit-code",
        "--",
        gitUrl(source.url),
        ref,
      ],
      ASK_MS,
      env
    );

    const commit = commitAt(ref, ran.stdout);

    if (commit !== undefined) {
      return commit;
    }

    if (ran.code === 0 || ran.code === 2) {
      return yield* new DockerError({
        message: `there is no branch ${source.branch} at ${source.url}`,
      });
    }

    const add = isSshRepo(source.url)
      ? `. ${WANTS_KEY}, if it is not there yet`
      : "";

    return yield* new DockerError({
      message: `git could not read ${source.url}: ${reasonOf(ran)}${add}`,
    });
  });

/** The digest `image`, which is on the machine, has at its registry, or undefined where docker knows none. */
export const digestOf = (image: string) =>
  Effect.map(
    docker([
      "image",
      "inspect",
      "--format",
      "{{range .RepoDigests}}{{println .}}{{end}}",
      image,
    ]),
    (digests) =>
      digests
        .split("\n")
        .find((each) => DIGEST.test(each) && repoOf(each) === repoOf(image))
  );

/** Told each name an image is about to be pulled as. */
export type WillPull = (
  name: string
) => Effect.Effect<void, DockerError, FileSystem.FileSystem | Host>;

/**
 * What a new release of `source` is built from: the commit its branch is at, or the digest its image
 * has at the registry, once pulled. A release keeps it, so a build that was cut off builds the same
 * again, however much the branch has moved. Docker may list a digest for each name an image has
 * here, a release's own among them, and only the source's can be pulled.
 */
export const newestOf = (
  source: ProjectSource,
  env: GitEnv,
  log: string,
  willPull: WillPull
) =>
  Effect.gen(function* () {
    if (source.kind === "repo") {
      return yield* headOf(source, env);
    }

    if (DIGEST.test(source.image)) {
      return source.image;
    }

    yield* willPull(source.image);
    yield* Effect.flatMap(
      logged(log, ["docker", "pull", source.image], BUILD_MS),
      (ran) => orWhy(ran, `docker did not pull ${source.image}`)
    );

    return (yield* digestOf(source.image)) ?? source.image;
  });

/**
 * Held while an image is on the machine under a name it was pulled as. Docker takes every name an
 * image has in a repo along with its digest, so a removal would take the one another pull reads.
 */
export const Naming = Context.Reference("devbox/daemon/Naming", {
  defaultValue: () => Semaphore.makeUnsafe(1),
});

/** Does `run` once no image is pulled, and has the next pull wait for it. */
export const whileNaming = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Naming, (naming) => naming.withPermit(run));

/** Does `run` as `whileNaming` does, but not at all while an image is pulled. */
export const unlessNaming = <A, E, R>(run: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Naming, (naming) => naming.withPermitsIfAvailable(1)(run));

/** Takes the name `tag` off an image, unless docker does not answer, and says whether it did. */
export const untag = (tag: string) =>
  Effect.gen(function* () {
    const { code } = yield* asked(["docker", "image", "rm", tag], STOP_MS);

    return code === 0 || (code !== TIMED_OUT && (yield* dockerAnswers));
  });

const FETCH_MS = 5 * 60_000;

// WARNING: docker's builder has no key for a private repo, so git reads it here, and `dir` must be gone afterwards since it holds the code.
const buildFetched = (
  image: string,
  {
    dir,
    env,
    log,
    of,
    url,
  }: {
    readonly dir: string;
    readonly env: GitEnv;
    readonly log: string;
    readonly of: string;
    readonly url: string;
  }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const clear = fs.remove(dir, { recursive: true, force: true });

    const cannot = Effect.mapError(
      () => new DockerError({ message: `devboxd cannot use ${dir}` })
    );

    const git = (...args: readonly string[]) =>
      Effect.flatMap(
        logged(log, ["git", "-C", dir, ...args], FETCH_MS, env),
        (ran) => orWhy(ran, `git did not fetch ${of.slice(0, 7)}`)
      );

    yield* Effect.gen(function* () {
      yield* clear.pipe(cannot);
      yield* fs
        .makeDirectory(dir, { recursive: true, mode: 0o700 })
        .pipe(cannot);
      yield* git("init", "--quiet");
      yield* git("fetch", "--quiet", "--depth", "1", "--", gitUrl(url), of);
      yield* git("checkout", "--quiet", "--detach", "FETCH_HEAD");
      yield* fs
        .remove(`${dir}/.git`, { recursive: true, force: true })
        .pipe(cannot);
      yield* Effect.flatMap(
        logged(
          log,
          ["docker", "build", "--tag", image, dir],
          BUILD_MS,
          NO_GIT_DIR
        ),
        (ran) => orWhy(ran, `docker did not build ${of.slice(0, 7)}`)
      );
    }).pipe(Effect.ensuring(Effect.ignore(clear)));
  });

/** Leaves the image of `release` on the machine, made from `of`, and what that said in `log`. */
export const build = (
  {
    dir,
    env,
    of,
    project,
    release,
    source,
    willPull,
  }: {
    readonly project: string;
    readonly release: string;
    readonly source: ProjectSource;
    readonly of: string;
    /** What git reads the repo with. */
    readonly env: GitEnv;
    /** A folder of this build's own, for a repo git has to fetch. */
    readonly dir: string;
    readonly willPull: WillPull;
  },
  log: string
) =>
  Effect.gen(function* () {
    const image = imageOf(project, release);

    if (source.kind === "repo" && isSshRepo(source.url)) {
      return yield* buildFetched(image, { dir, env, log, of, url: source.url });
    }

    if (source.kind === "repo") {
      return yield* Effect.flatMap(
        logged(
          log,
          ["docker", "build", "--tag", image, `${gitUrl(source.url)}#${of}`],
          BUILD_MS
        ),
        (ran) => orWhy(ran, `docker did not build ${of.slice(0, 7)}`)
      );
    }

    yield* willPull(of);
    yield* Effect.flatMap(
      logged(log, ["docker", "pull", of], BUILD_MS),
      (ran) => orWhy(ran, `docker did not pull ${of}`)
    );

    yield* docker(["tag", of, image]);
  });

/** Gives the release `to` the image of the release `from`, which is on the machine. */
export const sameImage = (project: string, from: string, to: string) =>
  docker(["tag", imageOf(project, from), imageOf(project, to)]);

const Containers = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      State: Schema.Struct({
        Status: Schema.String,
        StartedAt: Schema.String,
        ExitCode: Schema.Int,
      }),
      Config: Schema.Struct({
        Labels: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
      }),
      NetworkSettings: Schema.Struct({
        Networks: Schema.Record(
          Schema.String,
          Schema.Struct({ IPAddress: Schema.String })
        ),
      }),
    })
  )
);

/** A container, as docker has it now. */
export interface Labelled {
  readonly labels: Readonly<Record<string, string>>;
  readonly running: boolean;
  /** Whether it exited and docker waits to start it again, which it does ever more slowly. */
  readonly restarting: boolean;
  readonly startedAt: string;
  readonly exitCode: number;
  /** The address it has on each of its networks, by name, "" while it does not run. */
  readonly addresses: Readonly<Record<string, string>>;
}

const ABSENT =
  /no such (?:container|image|network|object|volume)|network \S+ not found/iu;

const areAbsent = ({ stderr }: Ran) =>
  stderr
    .trim()
    .split("\n")
    .every((line) => ABSENT.test(line));

/** The containers with `label`, a name or a `name=value`, running or not. One that goes meanwhile is left out. */
export const labelled = (label: string) =>
  Effect.gen(function* () {
    const ids = yield* docker([
      "ps",
      "--all",
      "--quiet",
      "--filter",
      `label=${label}`,
    ]);

    if (ids === "") {
      return [];
    }

    const ran = yield* asked([
      "docker",
      "container",
      "inspect",
      ...ids.split("\n"),
    ]);

    if (ran.code !== 0 && !areAbsent(ran)) {
      return yield* new DockerError({ message: reasonOf(ran) });
    }

    const read = Schema.decodeUnknownOption(Containers)(ran.stdout);

    if (Option.isNone(read)) {
      return yield* new DockerError({
        message: "docker described its containers in a way devboxd cannot read",
      });
    }

    return read.value.map(
      ({ Config, NetworkSettings, State }) =>
        ({
          labels: Config.Labels ?? {},
          running: State.Status === "running",
          restarting: State.Status === "restarting",
          startedAt: State.StartedAt,
          exitCode: State.ExitCode,
          addresses: Object.fromEntries(
            Object.entries(NetworkSettings.Networks).map(
              ([network, { IPAddress }]) => [network, IPAddress]
            )
          ),
        }) satisfies Labelled
    );
  });

/** A release's container, as docker has it now. `address` is "" while it does not run. */
export interface Container extends Omit<Labelled, "addresses" | "labels"> {
  readonly release: string;
  readonly address: string;
}

const RELEASE = /^\d+$/u;

const releasesIn = (containers: readonly Labelled[], project: string) =>
  containers.flatMap(({ addresses, labels, ...container }) => {
    const release = labels[RELEASE_LABEL] ?? "";

    return labels[PROJECT_LABEL] === project && RELEASE.test(release)
      ? [
          {
            ...container,
            release,
            address: addresses[networkOf(project)] ?? "",
          } satisfies Container,
        ]
      : [];
  });

/** The containers devboxd made for `project`, running or not. */
export const containersOf = (project: string) =>
  Effect.map(labelled(`${PROJECT_LABEL}=${project}`), (containers) =>
    releasesIn(containers, project)
  );

/** `containersOf` for any project, from one look at them all. */
export const containersHere = Effect.map(
  labelled(PROJECT_LABEL),
  (containers) => (project: string) => releasesIn(containers, project)
);

/** `builtOf` for any project, from one look at them all. */
export const builtHere = Effect.map(
  docker(["image", "ls", "--format", "{{.Repository}}\t{{.Tag}}", "devbox/*"]),
  (printed) => {
    const images = printed.split("\n").map((line) => line.split("\t"));

    return (project: string) =>
      images.flatMap(([repo, tag = ""]) =>
        repo === `devbox/${project}` && RELEASE.test(tag) ? [tag] : []
      );
  }
);

/** The releases of `project` whose image is on the machine. */
export const builtOf = (project: string) =>
  Effect.map(
    docker(["image", "ls", "--format", "{{.Tag}}", `devbox/${project}`]),
    (printed) => printed.split("\n").filter((tag) => RELEASE.test(tag))
  );

/** The releases of `project` the machine has an image or a container of, whoever wrote them down. */
export const heldOf = (project: string) =>
  Effect.gen(function* () {
    const containers = yield* containersOf(project);

    return [
      ...(yield* builtOf(project)),
      ...containers.map(({ release }) => release),
    ];
  });

/** What docker prints for `args`, which name one thing it holds, or null when it holds no such thing. */
export const unlessGone = (args: readonly string[]) =>
  Effect.gen(function* () {
    const ran = yield* asked(["docker", ...args]);

    if (ran.code === 0) {
      return ran.stdout.trim();
    }

    return ABSENT.test(ran.stderr)
      ? null
      : yield* new DockerError({ message: reasonOf(ran) });
  });

/** Whether docker holds what `args` inspect. It fails, and does not say no, where docker does not answer. */
export const exists = (args: readonly string[]) =>
  Effect.map(unlessGone(args), (printed) => printed !== null);

/** Leaves `network` on the machine, made with `args` where there is none. */
export const settleNetwork = (network: string, args: readonly string[] = []) =>
  Effect.gen(function* () {
    if (!(yield* exists(["network", "inspect", network]))) {
      yield* docker(["network", "create", ...args, network]);
    }
  });

/** Leaves the network of `project` on the machine. */
export const settleProjectNetwork = (project: string) =>
  settleNetwork(networkOf(project), ["--label", `${PROJECT_LABEL}=${project}`]);

const volumesLabelled = (label: string) =>
  Effect.map(
    docker([
      "volume",
      "ls",
      "--filter",
      `label=${label}`,
      "--format",
      `{{.Name}}\t{{.Label "${PROJECT_LABEL}"}}\t{{.Label "${DATA_LABEL}"}}`,
    ]),
    (printed) => {
      const volumes = printed.split("\n").map((line) => line.split("\t"));

      return (project: string) =>
        volumes
          .flatMap(([volume = "", of, at = ""]) =>
            of === project && at !== ""
              ? [{ path: at, volume } satisfies ProjectData]
              : []
          )
          .toSorted((a, b) => a.path.localeCompare(b.path));
    }
  );

/** `volumesOf` for any project, from one look at them all. */
export const volumesHere = volumesLabelled(PROJECT_LABEL);

/** The volumes on the machine that hold folders of `project`'s, by folder. */
export const volumesOf = (project: string) =>
  Effect.map(volumesLabelled(`${PROJECT_LABEL}=${project}`), (of) =>
    of(project)
  );

/** The folder on the machine that docker keeps `volume` in. */
export const mountpointOf = (volume: string) =>
  docker(["volume", "inspect", "--format", "{{.Mountpoint}}", volume]);

const settleVolume = (project: string, at: string) =>
  docker([
    "volume",
    "create",
    "--label",
    `${PROJECT_LABEL}=${project}`,
    "--label",
    `${DATA_LABEL}=${at}`,
    volumeOf(project, at),
  ]);

/**
 * Starts a release in a new container, in place of any it had. It gets a volume for each folder in
 * `data`, no port or folder of the machine's and no privilege, and only `PROXY` and its own project's containers reach it. `keeps`
 * has docker start it again whenever it exits, which only the live release does. An image that is
 * gone is never pulled, since a stranger may hold its name at docker's registry.
 */
export const start = (
  release: {
    readonly project: string;
    readonly release: string;
    readonly port: number;
    /** The project's env file, or null when it has none. */
    readonly env: string | null;
    readonly data: readonly string[];
  },
  keeps: boolean
) =>
  Effect.gen(function* () {
    const { data, env, port, project, release: id } = release;
    yield* settleProjectNetwork(project);
    yield* Effect.forEach(data, (at) => settleVolume(project, at));
    yield* remove(project, id);
    yield* docker(
      [
        "run",
        "--detach",
        "--pull",
        "never",
        "--name",
        containerOf(project, id),
        "--network",
        networkOf(project),
        "--label",
        `${PROJECT_LABEL}=${project}`,
        "--label",
        `${RELEASE_LABEL}=${id}`,
        "--restart",
        keeps ? "unless-stopped" : "no",
        "--security-opt",
        "no-new-privileges",
        "--pids-limit",
        "1024",
        "--log-driver",
        "json-file",
        "--log-opt",
        "max-size=10m",
        "--log-opt",
        "max-file=3",
        "--env",
        `PORT=${port}`,
        ...(env === null ? [] : ["--env-file", env]),
        ...data.flatMap((at) => [
          "--mount",
          `type=volume,src=${volumeOf(project, at)},dst=${at}`,
        ]),
        imageOf(project, id),
      ],
      60_000
    );
  });

/** Has docker start a release's container again whenever it exits, and at each boot. */
export const keepRunning = (project: string, release: string) =>
  docker([
    "container",
    "update",
    "--restart",
    "unless-stopped",
    containerOf(project, release),
  ]);

/**
 * Takes a release's container off the machine, stopped first, and does nothing where it has none.
 * The volumes its image made for it alone go too, and those with a name of the project's stay.
 */
export const remove = (project: string, release: string) =>
  Effect.gen(function* () {
    const name = containerOf(project, release);

    if (yield* exists(["container", "inspect", name])) {
      yield* docker(
        ["container", "stop", "--time", String(STOP_SECONDS), name],
        STOP_MS
      );
      yield* docker(["container", "rm", "--force", "--volumes", name], STOP_MS);
    }
  });

const SAID_BYTES = 1024 * 1024;

/** The last `lines` lines the container `name` wrote, `SAID_BYTES` at most, or none where there is none. */
export const saidIn = (name: string, lines: number) =>
  Effect.gen(function* () {
    const isThere = yield* exists(["container", "inspect", name]).pipe(
      Effect.orElseSucceed(() => false)
    );

    if (!isThere) {
      return Option.none<string>();
    }

    const host = yield* Host;

    const ran = yield* host.run(
      [
        "/bin/sh",
        "-c",
        'docker logs --timestamps --tail "$1" "$2" 2>&1 | tail -c "$3"',
        "devbox-logs",
        String(lines),
        name,
        String(SAID_BYTES),
      ],
      { timeoutMs: ASK_MS, limitBytes: SAID_BYTES }
    );

    return ran.code === 0 ? Option.some(ran.stdout) : Option.none<string>();
  });

/** The last `lines` lines a release's container wrote, or none where it has no container. */
export const saidBy = (project: string, release: string, lines: number) =>
  saidIn(containerOf(project, release), lines);

/** Takes `project`'s network off the machine, once `PROXY` has left it. */
export const removeNetwork = (project: string) =>
  Effect.gen(function* () {
    const network = networkOf(project);

    if (yield* exists(["network", "inspect", network])) {
      yield* docker(["network", "disconnect", "--force", network, PROXY]).pipe(
        Effect.ignore
      );
      yield* docker(["network", "rm", network]);
    }
  });

/**
 * Takes the image of a release off the machine, and the one it was pulled as, `of`, unless something
 * else there uses that one. Where `inTurn` is `unlessNaming`, both stay while an image is pulled.
 */
export const removeImage = (
  project: string,
  release: string,
  of: string | null,
  inTurn: typeof unlessNaming | typeof whileNaming
) => {
  const removed = docker(
    ["image", "rm", "--force", imageOf(project, release)],
    STOP_MS
  );

  return of !== null && DIGEST.test(of)
    ? inTurn(
        Effect.andThen(
          removed,
          docker(["image", "rm", of], STOP_MS).pipe(Effect.ignore)
        )
      )
    : removed;
};
