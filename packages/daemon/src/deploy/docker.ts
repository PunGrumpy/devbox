import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import type { ProjectSource } from "@devbox/machine/project.ts";
import { Effect, Option, Schema } from "effect";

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

/** The network a project's containers are on, with `PROXY` and no other project. */
export const networkOf = (project: string) => `devbox-${project}`;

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

const asked = (argv: readonly string[], timeoutMs = ASK_MS) =>
  Effect.flatMap(Host, (host) => host.run(argv, { timeoutMs }));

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

// WARNING: the limit is on what the command writes to any one file, so a build that never stops talking fails before it fills the disk.
const APPENDING = 'log="$1"; shift; ulimit -f 131072; exec "$@" >>"$log" 2>&1';

const logged = (log: string, argv: readonly string[], timeoutMs: number) =>
  Effect.flatMap(Host, (host) =>
    host.run(["/bin/sh", "-c", APPENDING, "devbox-deploy", log, ...argv], {
      timeoutMs,
      env: { GIT_TERMINAL_PROMPT: "0", BUILDKIT_PROGRESS: "plain" },
    })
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

const COMMIT = /^(?<commit>[0-9a-f]{40,64})\t/u;

const DIGEST = /@sha256:[0-9a-f]{64}$/u;

/**
 * What a new release of `source` is built from: the commit its branch is at, or the digest its image
 * has at the registry, once pulled. A release keeps it, so a build that was cut off builds the same
 * again, however much the branch has moved.
 */
export const newestOf = (source: ProjectSource, log: string) =>
  Effect.gen(function* () {
    if (source.kind === "repo") {
      const ran = yield* asked([
        "git",
        "-c",
        "credential.helper=",
        "ls-remote",
        "--exit-code",
        "--",
        gitUrl(source.url),
        `refs/heads/${source.branch}`,
      ]);

      const commit = COMMIT.exec(ran.stdout)?.groups?.commit;

      if (commit !== undefined) {
        return commit;
      }

      return yield* new DockerError({
        message:
          ran.code === 2
            ? `there is no branch ${source.branch} at ${source.url}`
            : `git could not read ${source.url}: ${reasonOf(ran)}`,
      });
    }

    yield* Effect.flatMap(
      logged(log, ["docker", "pull", source.image], BUILD_MS),
      (ran) => orWhy(ran, `docker did not pull ${source.image}`)
    );

    const digests = yield* docker([
      "image",
      "inspect",
      "--format",
      "{{range .RepoDigests}}{{println .}}{{end}}",
      source.image,
    ]);

    return (
      digests.split("\n").find((digest) => DIGEST.test(digest)) ?? source.image
    );
  });

/** Leaves the image of `release` on the machine, made from `of`, and what that said in `log`. */
export const build = (
  {
    of,
    project,
    release,
    source,
  }: {
    readonly project: string;
    readonly release: string;
    readonly source: ProjectSource;
    readonly of: string;
  },
  log: string
) =>
  Effect.gen(function* () {
    const image = imageOf(project, release);

    if (source.kind === "repo") {
      return yield* Effect.flatMap(
        logged(
          log,
          [
            "docker",
            "build",
            "--label",
            `${PROJECT_LABEL}=${project}`,
            "--tag",
            image,
            `${gitUrl(source.url)}#${of}`,
          ],
          BUILD_MS
        ),
        (ran) => orWhy(ran, `docker did not build ${of.slice(0, 7)}`)
      );
    }

    yield* Effect.flatMap(
      logged(log, ["docker", "pull", of], BUILD_MS),
      (ran) => orWhy(ran, `docker did not pull ${of}`)
    );

    yield* docker(["tag", of, image]);
  });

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

/** A release's container, as docker has it now. `address` is "" while it does not run. */
export interface Container {
  readonly release: string;
  readonly running: boolean;
  readonly startedAt: string;
  readonly exitCode: number;
  readonly address: string;
}

/** The containers of `project`, running or not. */
export const containersOf = (project: string) =>
  Effect.gen(function* () {
    const ids = yield* docker([
      "ps",
      "--all",
      "--quiet",
      "--filter",
      `label=${PROJECT_LABEL}=${project}`,
    ]);

    if (ids === "") {
      return [];
    }

    const printed = yield* docker(["container", "inspect", ...ids.split("\n")]);
    const read = Schema.decodeUnknownOption(Containers)(printed);

    if (Option.isNone(read)) {
      return yield* new DockerError({
        message: "docker described its containers in a way devboxd cannot read",
      });
    }

    return read.value.map(
      ({ Config, NetworkSettings, State }) =>
        ({
          release: Config.Labels?.[RELEASE_LABEL] ?? "",
          running: State.Status === "running",
          startedAt: State.StartedAt,
          exitCode: State.ExitCode,
          address:
            NetworkSettings.Networks[networkOf(project)]?.IPAddress ?? "",
        }) satisfies Container
    );
  });

/** The releases of `project` whose image is on the machine. */
export const builtOf = (project: string) =>
  Effect.map(
    docker(["image", "ls", "--format", "{{.Tag}}", `devbox/${project}`]),
    (printed) => printed.split("\n").filter((tag) => /^\d+$/u.test(tag))
  );

const ABSENT = /no such|not found/iu;

/** Whether docker holds what `args` inspect. It fails, and does not say no, where docker does not answer. */
export const exists = (args: readonly string[]) =>
  Effect.gen(function* () {
    const ran = yield* asked(["docker", ...args]);

    if (ran.code === 0 || ABSENT.test(ran.stderr)) {
      return ran.code === 0;
    }

    return yield* new DockerError({ message: reasonOf(ran) });
  });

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

/**
 * Starts a release in a new container, in place of any it had. It gets no volume, no port of the
 * machine's and no privilege, and only `PROXY` and its own project's containers reach it. `keeps`
 * has docker start it again whenever it exits, which only the live release does.
 */
export const start = (
  release: {
    readonly project: string;
    readonly release: string;
    readonly port: number;
    /** The project's env file, or null when it has none. */
    readonly env: string | null;
  },
  keeps: boolean
) =>
  Effect.gen(function* () {
    const { env, port, project, release: id } = release;
    yield* settleProjectNetwork(project);
    yield* remove(project, id);
    yield* docker(
      [
        "run",
        "--detach",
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

/** Takes a release's container off the machine, stopped first, and does nothing where it has none. */
export const remove = (project: string, release: string) =>
  Effect.gen(function* () {
    const name = containerOf(project, release);

    if (yield* exists(["container", "inspect", name])) {
      yield* docker(
        ["container", "stop", "--time", String(STOP_SECONDS), name],
        STOP_MS
      );
      yield* docker(["container", "rm", "--force", name], STOP_MS);
    }
  });

/** The last `lines` lines a release's container wrote, or none where it has no container. */
export const saidBy = (project: string, release: string, lines: number) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      [
        "/bin/sh",
        "-c",
        'exec docker logs --timestamps --tail "$1" "$2" 2>&1',
        "devbox-logs",
        String(lines),
        containerOf(project, release),
      ],
      { timeoutMs: ASK_MS, limitBytes: 4 * 1024 * 1024 }
    );

    return ran.code === 0 ? Option.some(ran.stdout) : Option.none<string>();
  });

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
 * else there uses that one.
 */
export const removeImage = (
  project: string,
  release: string,
  of: string | null
) =>
  Effect.gen(function* () {
    yield* docker(
      ["image", "rm", "--force", imageOf(project, release)],
      STOP_MS
    );

    if (of !== null && DIGEST.test(of)) {
      yield* docker(["image", "rm", of], STOP_MS).pipe(Effect.ignore);
    }
  });
