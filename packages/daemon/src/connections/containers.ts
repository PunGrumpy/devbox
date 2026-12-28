import type { Holder } from "@devbox/machine/connections.ts";
import { Host } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { serverOf } from "../databases/docker.ts";
import { docker } from "../deploy/docker.ts";
import { PROXY } from "../deploy/proxy.ts";

const DOCKER_MS = 5000;

/** devbox's own proxy, as the holder of its connections. */
export const PROXY_HOLDER = { kind: "proxy", name: PROXY } satisfies Holder;

const RELEASE = /^devbox-(?<project>[a-z0-9].*)-\d+$/u;

/**
 * What of devbox's the container `name` is, or null for anybody else's. It goes by the name, which
 * only whoever starts a container gives it, and not by a label, which its image may bring.
 */
export const holderNamed = (name: string) => {
  if (name === PROXY) {
    return PROXY_HOLDER;
  }

  const server = serverOf("");

  if (name.startsWith(server)) {
    return {
      kind: "database",
      name: name.slice(server.length),
    } satisfies Holder;
  }

  const project = RELEASE.exec(name)?.groups?.project;

  return project === undefined
    ? null
    : ({ kind: "project", name: project } satisfies Holder);
};

/**
 * Whose each of devbox's containers that run now is, by the process docker started it with. None on a
 * machine without docker. It fails where docker does not answer.
 */
export const containersByPid = Effect.gen(function* () {
  const host = yield* Host;

  if (!(yield* host.which("docker"))) {
    return new Map<number, Holder>();
  }

  const ids = yield* docker(
    ["ps", "--quiet", "--no-trunc", "--filter", "name=devbox-"],
    DOCKER_MS
  );

  const printed =
    ids === ""
      ? ""
      : yield* docker(
          [
            "container",
            "inspect",
            "--format",
            "{{.State.Pid}} {{.Name}}",
            ...ids.split("\n"),
          ],
          DOCKER_MS
        );

  return new Map(
    printed.split("\n").flatMap((line) => {
      const [pid = "", name = ""] = line.split(" /");
      const holder = holderNamed(name);

      return holder === null || Number(pid) <= 0
        ? []
        : [[Number(pid), holder] as const];
    })
  );
});
