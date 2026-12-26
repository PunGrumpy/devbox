import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { projectsHere } from "@devbox/daemon/deploy/projects.ts";
import type { Projects, Taken } from "@devbox/daemon/deploy/projects.ts";
import { PROXY, PROXY_NETWORK } from "@devbox/daemon/deploy/proxy.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Result } from "effect";

import { check } from "./support/local-worker.ts";

const DOMAIN = "whoami.example.com";
const NAME = "smoke";

// WARNING: a GitHub runner may have a proxy of its own on port 443, so this takes other ports.
const PORTS = { http: 8080, https: 8443 };
const BY = "deploy smoke";
const WITHIN_MS = 300_000;

const FROM_IMAGE = {
  name: NAME,
  source: { kind: "image", image: "traefik/whoami:v1.11.0" },
  port: 80,
  health: "/health",
  domains: [DOMAIN],
  https: false,
  data: [],
} satisfies ProjectSpec;

const FROM_REPO = {
  ...FROM_IMAGE,
  source: {
    kind: "repo",
    url: "https://github.com/traefik/whoami",
    branch: "master",
    follow: false,
  },
} satisfies ProjectSpec;

const THAT_EXITS = {
  ...FROM_IMAGE,
  source: { kind: "image", image: "hello-world:latest" },
} satisfies ProjectSpec;

// WARNING: docker publishes a container's ports on its first network by name, and a name of "0" sorts first of any project's.
const NEIGHBOUR = {
  ...FROM_IMAGE,
  name: "0",
  domains: ["neighbour.example.com"],
} satisfies ProjectSpec;

const docker = async (...args: readonly string[]) => {
  const child = Bun.spawn(["docker", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });

  const said = await new Response(child.stdout).text();
  const code = await child.exited;

  return { code, said: said.trim() };
};

interface Visit {
  readonly host: string;
  readonly said: string;
}

const visit = async () => {
  try {
    const answered = await fetch(`http://127.0.0.1:${PORTS.http}/`, {
      headers: { host: DOMAIN },
      signal: AbortSignal.timeout(5000),
    });

    const text = await answered.text();
    const host = /^Hostname: (?<id>\S+)$/mu.exec(text)?.groups?.id ?? "";

    return { host, said: `${answered.status} ${text}` } satisfies Visit;
  } catch (error) {
    return { host: "", said: String(error) } satisfies Visit;
  }
};

const checkServedBy = async (release: string) => {
  const { said } = await docker(
    "container",
    "inspect",
    "--format",
    "{{.Config.Hostname}}",
    `devbox-${NAME}-${release}`
  );

  const visited = await visit();

  check(
    said !== "" && said === visited.host,
    `Caddy sends the domain to release ${release}'s container`,
    `${said}: ${visited.said}`
  );
};

const logOf = (
  projects: Projects,
  log: "app" | "deploy" = "deploy",
  project = NAME
) =>
  Effect.map(
    projects.log({ log, project, release: null, lines: 40 }),
    Result.getOrThrow
  );

const taken = (asked: Effect.Effect<Result.Result<Taken, unknown>>) =>
  Effect.map(asked, (result) => {
    check(Result.isSuccess(result), "devboxd takes the deploy", String(result));
  });

const ended = (projects: Projects, project = NAME) =>
  Effect.gen(function* () {
    const until = performance.now() + WITHIN_MS;

    while (performance.now() < until) {
      const read = yield* logOf(projects, "deploy", project);

      if (read.project.deployment.next === null) {
        return read;
      }

      yield* Effect.sleep(500);
    }

    throw new Error("the deploy did not end in time");
  });

const outcomeOf = ({
  lines,
  project,
}: Effect.Success<ReturnType<typeof logOf>>) =>
  JSON.stringify({ lines, project }, null, 2);

const visiting = Effect.gen(function* () {
  const seen = { answered: 0, lost: 0, why: "" };

  yield* Effect.forkScoped(
    Effect.promise(async () => {
      const { host, said } = await visit();
      seen.answered += host === "" ? 0 : 1;
      seen.lost += host === "" ? 1 : 0;
      seen.why = host === "" ? said : seen.why;
    }).pipe(Effect.andThen(Effect.sleep(20)), Effect.forever)
  );

  return seen;
});

const firstDeploy = (projects: Projects) =>
  Effect.gen(function* () {
    yield* taken(projects.settle({ spec: FROM_IMAGE, by: BY }));
    const first = yield* ended(projects);

    check(
      first.project.deployment.live === "1" &&
        (first.project.releases[0]?.of ?? "").includes("@sha256:"),
      "a project from an image goes live, held to the image's digest",
      outcomeOf(first)
    );
    yield* Effect.promise(async () => {
      await checkServedBy("1");
    });
  });

const cutOffDeploy = (projects: Projects) =>
  Effect.gen(function* () {
    yield* taken(projects.settle({ spec: FROM_REPO, by: BY }));
    yield* Effect.sleep(3000);
    const { project } = yield* logOf(projects);

    check(
      project.deployment.next === "2" &&
        project.releases[0]?.outcome === "deploying",
      "devboxd stops 3 s into a build from a repo's Dockerfile",
      JSON.stringify(project)
    );
  });

const besideANeighbour = (projects: Projects) =>
  Effect.gen(function* () {
    yield* taken(projects.settle({ spec: NEIGHBOUR, by: BY }));
    const neighbour = yield* ended(projects, NEIGHBOUR.name);

    check(
      neighbour.project.deployment.live === "1",
      "a second project from the same image goes live beside the first",
      outcomeOf(neighbour)
    );

    const removed = yield* projects.remove(NEIGHBOUR.name);
    check(Result.isSuccess(removed), "and is removed again");
  });

const goesOn = (projects: Projects) =>
  Effect.gen(function* () {
    const seen = yield* visiting;
    const second = yield* ended(projects);
    yield* Effect.sleep(1000);

    check(
      second.project.deployment.live === "2" &&
        /^[0-9a-f]{40}$/u.test(second.project.releases[0]?.of ?? ""),
      "started again, devboxd builds the same commit and puts it live",
      outcomeOf(second)
    );
    yield* Effect.promise(async () => {
      await checkServedBy("2");
    });

    yield* taken(projects.settle({ spec: THAT_EXITS, by: BY }));
    const third = yield* ended(projects);

    check(
      third.project.deployment.live === "2" &&
        (third.project.releases[0]?.why ?? "").includes("exited with code 0") &&
        third.lines.some((line) => line.includes("Hello from Docker!")),
      "an image that exits fails, with its last words in the log, and release 2 stays live",
      outcomeOf(third)
    );

    yield* taken(projects.deploy({ project: NAME, release: "1", by: BY }));
    const back = yield* ended(projects);

    check(
      back.project.deployment.live === "4" &&
        back.project.releases[0]?.back === "1",
      "a rollback puts release 1 live again, as release 4",
      outcomeOf(back)
    );
    yield* Effect.promise(async () => {
      await checkServedBy("4");
    });

    yield* taken(projects.settle({ spec: FROM_IMAGE, by: BY }));
    const again = yield* ended(projects);

    check(
      again.project.deployment.live === "5",
      "the same image deploys again as a release of its own",
      outcomeOf(again)
    );
    yield* Effect.promise(async () => {
      await checkServedBy("5");
    });

    yield* besideANeighbour(projects);

    check(
      seen.lost === 0 && seen.answered > 50,
      `no visitor was lost over two deploys, a failed one, a rollback and a neighbour, of ${seen.answered}`,
      `${seen.lost} lost, the last one to ${seen.why}`
    );

    const app = yield* logOf(projects, "app");

    check(
      app.lines.some((line) => line.includes("Starting up on port 80")),
      "the app's log is what its container wrote",
      app.lines.join("\n")
    );
  });

const LEFT = [
  ["container", "ls", "--all", "--quiet", "--filter"],
  ["network", "ls", "--quiet", "--filter"],
] as const;

const pulledNow = async () => {
  const pulled = await Promise.all(
    ["traefik/whoami", "hello-world"].map(
      async (repo) => await docker("image", "ls", "--all", "--quiet", repo)
    )
  );

  return pulled.map(({ said }) => said).join("\n");
};

const removal = (projects: Projects, pulledBefore: string) =>
  Effect.gen(function* () {
    const removed = yield* projects.remove(NAME);
    check(Result.isSuccess(removed), "devboxd removes the project");

    const left = yield* Effect.promise(
      async () =>
        await Promise.all([
          ...LEFT.map(
            async (args) =>
              await docker(...args, `label=devbox.project=${NAME}`)
          ),
          docker("image", "ls", "--quiet", `devbox/${NAME}`),
        ])
    );

    check(
      left.every(({ said }) => said === ""),
      "nothing of it is left: no container, network or image",
      JSON.stringify(left)
    );
    const pulled = yield* Effect.promise(pulledNow);
    check(
      pulled === pulledBefore,
      "nor an image it pulled that was not there before",
      pulled
    );
    const after = yield* Effect.promise(visit);
    check(after.host === "", "Caddy answers its domain no more", after.said);
  });

const here = Layer.mergeAll(Output.layer, Host.layer, Http.layer).pipe(
  Layer.provideMerge(BunServices.layer)
);

const base = await mkdtemp(path.join(tmpdir(), "devbox-deploy-smoke-"));

const daemon = async <E>(
  use: (
    projects: Projects
  ) => Effect.Effect<void, E, Effect.Services<typeof visiting>>
) => {
  await Effect.runPromise(
    projectsHere({
      etc: path.join(base, "etc"),
      state: path.join(base, "state"),
      ports: PORTS,
    }).pipe(Effect.flatMap(use), Effect.scoped, Effect.provide(here))
  );
};

const mine = await docker("container", "inspect", PROXY);
const answers = await docker("version");

if (mine.code === 0 || answers.code !== 0) {
  console.error(
    mine.code === 0
      ? `${PROXY} is here already, and the deploy smoke would remove it. Run it on a machine without it, such as CI's Deploy job`
      : "the deploy smoke needs a docker that answers"
  );
  process.exit(1);
}

const pulledBefore = await pulledNow();

try {
  await daemon((projects) =>
    Effect.andThen(firstDeploy(projects), cutOffDeploy(projects))
  );
  await daemon((projects) =>
    Effect.andThen(goesOn(projects), removal(projects, pulledBefore))
  );
  console.log("deploy smoke passed");
} finally {
  await docker("container", "rm", "--force", PROXY);
  await docker("network", "rm", PROXY_NETWORK);
  await docker("volume", "rm", `${PROXY}-data`);
  await rm(base, { recursive: true, force: true });
}
