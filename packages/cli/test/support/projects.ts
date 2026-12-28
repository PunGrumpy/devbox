import { generateKeyPairSync } from "node:crypto";
import path from "node:path";
import { setImmediate as turned } from "node:timers/promises";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import { databasesHere } from "@devbox/daemon/databases/databases.ts";
import type { Databases } from "@devbox/daemon/databases/databases.ts";
import { VISITOR_PORTS } from "@devbox/daemon/deploy/files.ts";
import { projectsHere } from "@devbox/daemon/deploy/projects.ts";
import type { Projects } from "@devbox/daemon/deploy/projects.ts";
import { RUNS_NOTHING } from "@devbox/daemon/ops.ts";
import type { Host } from "@devbox/machine/host.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import {
  KEY_HEADER,
  publicKeyOf,
  ROOT_OPS,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import type { Fields, RootOp } from "@devbox/machine/signed.ts";
import { Context, DateTime, Effect, FileSystem, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";

import { withDocker } from "./docker.ts";
import type { Behaviour, FakeDocker } from "./docker.ts";
import { makeMachine } from "./host.ts";
import { readJson } from "./json.ts";
import { runWith } from "./run.ts";

/** The key of the hub these machines trust. */
export const HUB_KEY = generateKeyPairSync("ed25519").privateKey;

/** The public repo `WEB` is built from. */
export const URL = "https://github.com/example/web";

/** A project as a person sets it up. */
export const WEB = {
  name: "web",
  source: { kind: "repo", url: URL, branch: "main", follow: false },
  port: 3000,
  health: "/healthz",
  domains: ["app.example.com"],
  https: true,
  data: [],
} satisfies ProjectSpec;

/** The commit of a version a test pushed. */
export const commitOf = (version: string) => version.repeat(40);

/** Has the branch of a repo at `version`, which behaves as told. */
export const push = (
  docker: FakeDocker,
  version: string,
  behaviour: Behaviour = "well",
  url = URL
) => {
  docker.branches.set(`${url}.git refs/heads/main`, commitOf(version));
  docker.behaviours.set(commitOf(version), behaviour);
};

/** A machine with docker, whose repo has version a. */
export const serverWith = () => {
  const m = makeMachine({ uid: 0, systemd: true });
  const etc = path.join(m.base, "etc/devbox");
  const state = path.join(m.base, "var/lib/devboxd");
  const docker = withDocker(m, state);
  push(docker, "a");

  return { m, docker, etc, state };
};

/** A machine `serverWith` made. */
export type Server = ReturnType<typeof serverWith>;

interface Working {
  opened: number;
  begun: number;
  restedAt: number;
  readonly ran: () => number;
}

const working = (ran: () => number) => {
  const work: Working = { opened: 0, begun: 0, restedAt: -1, ran };

  return work;
};

const Work = Context.Reference("devbox/test/Work", {
  defaultValue: () => working(() => 0),
});

const onDisk = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Work, (work) =>
    Effect.suspend(() => {
      work.opened += 1;
      work.begun += 1;

      return Effect.ensuring(
        effect,
        Effect.sync(() => {
          work.opened -= 1;
        })
      );
    })
  );

const watchedDisk = Layer.effect(
  FileSystem.FileSystem,
  Effect.map(FileSystem.FileSystem, (fs) => ({
    ...fs,
    chmod: (...asked) => onDisk(fs.chmod(...asked)),
    chown: (...asked) => onDisk(fs.chown(...asked)),
    copyFile: (...asked) => onDisk(fs.copyFile(...asked)),
    exists: (...asked) => onDisk(fs.exists(...asked)),
    makeDirectory: (...asked) => onDisk(fs.makeDirectory(...asked)),
    readDirectory: (...asked) => onDisk(fs.readDirectory(...asked)),
    readFile: (...asked) => onDisk(fs.readFile(...asked)),
    readFileString: (...asked) => onDisk(fs.readFileString(...asked)),
    realPath: (...asked) => onDisk(fs.realPath(...asked)),
    remove: (...asked) => onDisk(fs.remove(...asked)),
    rename: (...asked) => onDisk(fs.rename(...asked)),
    stat: (...asked) => onDisk(fs.stat(...asked)),
    writeFileString: (...asked) => onDisk(fs.writeFileString(...asked)),
  }))
);

const STILL_TURNS = 4;

const untilStill: (
  work: Working,
  before: number,
  still: number
) => Promise<void> = async (work, before, still) => {
  await turned();
  const now = work.begun + work.ran();
  const isStill = work.opened === 0 && now === before;

  if (isStill && (still === STILL_TURNS || now === work.restedAt)) {
    work.restedAt = now;
  } else {
    await untilStill(work, now, isStill ? still + 1 : 0);
  }
};

/**
 * Waits until devboxd has nothing left to do before the clock moves: nothing asked of the disk is
 * open, and for some turns of the event loop it asks for nothing more. One look is not enough, since
 * it may come between two things devboxd does.
 */
export const atRest = Effect.flatMap(Work, (work) =>
  Effect.promise(async () => {
    await untilStill(work, work.begun + work.ran(), 0);
  })
);

/**
 * A second goes by, and what waited for it runs. It starts once devboxd is at rest, so a slow disk
 * does not make devboxd late by the clock it goes by.
 */
export const aSecond = Effect.andThen(atRest, TestClock.adjust(1000));

const WATCHED_S = 40;

const hubOf = (answer: ReturnType<typeof answerer>, list: Projects["list"]) => {
  const ask = (op: RootOp, fields: Fields) =>
    Effect.gen(function* () {
      const challenged = yield* answer({ id: "c", ask: "challenge" });
      const nonce = "nonce" in challenged ? challenged.nonce : "";

      const signed = signRequest(
        HUB_KEY,
        DateTime.toDateUtc(yield* DateTime.now),
        nonce,
        op,
        fields
      );

      const up = yield* answer({
        id: "d",
        ask: "do",
        body: signed.body,
        key: signed.headers[KEY_HEADER],
        signature: signed.headers[SIGNATURE_HEADER],
      });

      const said = "status" in up ? up : { status: 0, body: "" };

      return {
        status: said.status,
        text: said.body,
        frame: JSON.stringify(up),
      };
    });

  const settle = (spec: ProjectSpec) =>
    ask("project", { spec: JSON.stringify(spec), by: "octocat" });

  const deploy = (project = "web") => ask("deploy", { project, by: "octocat" });

  const rollBack = (release: string) =>
    ask("deploy", { release, project: "web", by: "octocat" });

  const log = (fields: Fields = {}) =>
    ask("project-log", {
      log: "deploy",
      lines: "50",
      project: "web",
      ...fields,
    });

  const project = (name = "web") =>
    Effect.map(list, (projects) => {
      const found = projects.find((each) => each.name === name);

      if (found === undefined) {
        throw new Error(`the machine reports no project ${name}`);
      }

      return found;
    });

  const settled = (name = "web", watched = WATCHED_S) =>
    Effect.gen(function* () {
      for (let round = 0; round < 400; round += 1) {
        yield* aSecond;
        const now = yield* project(name);

        if (now.deployment.next === null && round > watched) {
          yield* atRest;

          return yield* project(name);
        }
      }

      throw new Error(`${name} was still on its way`);
    });

  return { ask, deploy, log, project, rollBack, settle, settled };
};

/** What a hub asks of a machine, signed as the hub does. */
export type Hub = ReturnType<typeof hubOf> &
  Pick<Projects, "changed"> & { readonly databases: Databases["list"] };

/** Runs devboxd on a machine while `use` asks things of it. */
export const daemon = async <A, E>(
  { m, etc, state }: Server,
  use: (hub: Hub) => Effect.Effect<A, E, FileSystem.FileSystem | Host>,
  ops: readonly RootOp[] = ROOT_OPS
) => {
  const { value, err } = await runWith(
    m,
    Effect.gen(function* () {
      const projects = yield* projectsHere({
        etc,
        state,
        ports: VISITOR_PORTS,
      });

      const databases = yield* databasesHere({ etc, state }, projects);

      const answer = answerer({
        ops,
        runs: { ...RUNS_NOTHING, databases, projects },
        trust: [publicKeyOf(HUB_KEY)],
        log: actionLogFile(m.base),
      });

      return yield* use({
        ...hubOf(answer, projects.list),
        changed: projects.changed,
        databases: databases.list,
      });
    }).pipe(
      Effect.scoped,
      Effect.provide(watchedDisk),
      Effect.provideService(
        Work,
        working(() => m.calls.length)
      ),
      Effect.provide(TestClock.layer())
    )
  );

  return { value, err };
};

/** `seconds` go by, one at a time. */
export const goBy = (seconds: number) =>
  Effect.repeat(aSecond, { times: seconds - 1 });

/** Has the command `isHeld` picks end once somebody calls what this gives, and not before. */
export const heldAt = (
  { m }: Server,
  isHeld: (argv: readonly string[]) => boolean
) => {
  const { respondLater } = m;
  const { promise, resolve } = Promise.withResolvers<null>();

  m.respondLater = (argv, env) =>
    isHeld(argv)
      ? Effect.promise(async () => {
          await promise;

          return m.respond(argv, env) ?? { code: 1, stderr: "", stdout: "" };
        })
      : respondLater(argv, env);

  return () => {
    resolve(null);
  };
};

/** Has docker pull `image` until somebody calls what this gives. */
export const heldPull = (server: Server, image: string) =>
  heldAt(server, (argv) => argv.includes("pull") && argv.at(-1) === image);

/** Sets a project up and waits until it is no longer on its way. */
export const deployed = async (server: Server, spec: ProjectSpec = WEB) =>
  await daemon(server, (hub) =>
    Effect.andThen(hub.settle(spec), hub.settled(spec.name))
  );

/** The containers that run, by name. */
export const runningOn = (docker: FakeDocker) =>
  [...docker.containers]
    .flatMap(([name, { running }]) => (running ? [name] : []))
    .toSorted();

/** Why an answer says it refused. */
export const errorIn = (text: string) =>
  readJson(Schema.Struct({ error: Schema.String }), text).error;
