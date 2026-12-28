import path from "node:path";

import type { ProjectSpec } from "@devbox/machine/project.ts";
import { Effect, FileSystem, Option, Schedule } from "effect";

import { settleFile } from "../unit.ts";
import {
  docker,
  DockerError,
  networkOf,
  settleNetwork,
  settleProjectNetwork,
  unlessGone,
} from "./docker.ts";
import type { ProjectPlaces } from "./files.ts";
import {
  CADDYFILE,
  PROXY,
  PROXY_IMAGE,
  PROXY_NETWORK,
  filedIn,
  proxiedIn,
  siteOf,
} from "./proxy.ts";

const PULL_MS = 5 * 60_000;

const proxyDir = (state: string) => path.join(state, "proxy");

const siteFile = (state: string, project: string) =>
  path.join(proxyDir(state), "sites", `${project}.caddy`);

const unwritten = (file: string) =>
  Effect.mapError(
    () => new DockerError({ message: `devboxd could not write ${file}` })
  );

const proxyHere = Effect.gen(function* () {
  const printed = yield* unlessGone([
    "container",
    "inspect",
    "--format",
    "{{.State.Status}}{{range $name, $net := .NetworkSettings.Networks}} {{$name}}{{end}}",
    PROXY,
  ]);

  if (printed === null) {
    return null;
  }

  const [status, ...networks] = printed.split(" ");

  return { networks, running: status === "running" };
});

const loaded = docker([
  "exec",
  PROXY,
  "wget",
  "-qO-",
  "http://127.0.0.1:2019/config/",
]);

const onceItAnswers = Effect.retry(loaded, {
  times: 15,
  schedule: Schedule.spaced("1 second"),
});

const settleProxy = ({ ports, state }: ProjectPlaces) =>
  Effect.gen(function* () {
    const dir = proxyDir(state);
    const caddyfile = path.join(dir, "Caddyfile");
    yield* settleFile(caddyfile, CADDYFILE, 0o644).pipe(unwritten(caddyfile));
    const proxy = yield* proxyHere;

    if (proxy?.running === true) {
      return;
    }

    if (proxy !== null) {
      yield* docker(["container", "start", PROXY]);
    }

    if (proxy === null) {
      yield* settleNetwork(PROXY_NETWORK);
      yield* docker(
        [
          "run",
          "--detach",
          "--name",
          PROXY,
          "--network",
          PROXY_NETWORK,
          "--restart",
          "unless-stopped",
          "--security-opt",
          "no-new-privileges",
          "--log-driver",
          "json-file",
          "--log-opt",
          "max-size=10m",
          "--log-opt",
          "max-file=3",
          "--publish",
          `${ports.http}:80`,
          "--publish",
          `${ports.https}:443`,
          "--publish",
          `${ports.https}:443/udp`,
          "--volume",
          `${dir}:/etc/caddy:ro`,
          "--volume",
          `${PROXY}-data:/data`,
          PROXY_IMAGE,
        ],
        PULL_MS
      );
    }

    yield* onceItAnswers;
  });

const joinNetwork = (project: string) =>
  Effect.gen(function* () {
    yield* settleProjectNetwork(project);
    const network = networkOf(project);

    const proxy = yield* proxyHere;

    if (proxy?.networks.includes(network) === false) {
      yield* docker(["network", "connect", network, PROXY]);
    }
  });

const reload = docker(
  [
    "exec",
    PROXY,
    "caddy",
    "reload",
    "--config",
    "/etc/caddy/Caddyfile",
    "--adapter",
    "caddyfile",
  ],
  30_000
);

/**
 * The release of a project that visitors reach now, or null when they reach none, as when `PROXY` was
 * made again and has yet to join the project's network. One look answers for any project, and one that
 * failed fails for each as it asks.
 */
export const proxiedHere = Effect.gen(function* () {
  const proxy = yield* proxyHere;

  if (proxy?.running !== true) {
    return () => Effect.succeed(null);
  }

  const config = yield* Effect.result(loaded);

  return (project: string) =>
    proxy.networks.includes(networkOf(project))
      ? Effect.map(Effect.fromResult(config), (text) =>
          proxiedIn(text, project)
        )
      : Effect.succeed(null);
}).pipe(Effect.catch((error) => Effect.succeed(() => Effect.fail(error))));

const proxiedNow = (project: string) =>
  Effect.flatMap(proxiedHere, (of) => of(project));

/** The release of `project` that its site file sends visitors to, or null when it has none. */
export const filedNow = ({ state }: ProjectPlaces, project: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const site = yield* fs
      .readFileString(siteFile(state, project))
      .pipe(Effect.orElseSucceed(() => ""));

    return filedIn(site, project);
  });

const settleSite = (file: string, site: Option.Option<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    yield* Option.match(site, {
      onNone: () => fs.remove(file, { force: true }).pipe(unwritten(file)),
      onSome: (text) => settleFile(file, text, 0o644).pipe(unwritten(file)),
    });
  });

/**
 * Sends `project`'s visitors to `to`, or to nothing when it is null, and fails unless Caddy then
 * says it does. A site Caddy refuses, or does not take, is taken back, since it reads every project's site together
 * and one it cannot read would hold up them all.
 */
export const sendTo = (
  places: ProjectPlaces,
  project: string,
  to: { readonly spec: ProjectSpec; readonly release: string } | null
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = siteFile(places.state, project);
    const before = yield* fs.readFileString(file).pipe(Effect.option);

    yield* Effect.gen(function* () {
      yield* settleSite(
        file,
        Option.map(Option.fromNullishOr(to), ({ release, spec }) =>
          siteOf(spec, release)
        )
      );

      if (to === null && (yield* proxyHere)?.running !== true) {
        return;
      }

      yield* settleProxy(places);

      if (to !== null) {
        yield* joinNetwork(project);
      }

      yield* reload;

      if ((yield* proxiedNow(project)) !== (to?.release ?? null)) {
        return yield* new DockerError({
          message: "Caddy did not take the change",
        });
      }
    }).pipe(
      Effect.tapError(() => settleSite(file, before).pipe(Effect.ignore))
    );
  });

/** The domains the machine holds a certificate for. */
export const certificatesHere = Effect.map(
  docker([
    "exec",
    PROXY,
    "find",
    "/data/caddy/certificates",
    "-name",
    "*.crt",
  ]).pipe(Effect.orElseSucceed(() => "")),
  (printed) =>
    new Set(printed.split("\n").map((file) => path.basename(file, ".crt")))
);
