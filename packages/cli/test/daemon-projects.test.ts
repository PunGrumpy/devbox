import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import { VISITOR_PORTS } from "@devbox/daemon/deploy/files.ts";
import { MAX_STARTS } from "@devbox/daemon/deploy/keeper.ts";
import { projectsHere } from "@devbox/daemon/deploy/projects.ts";
import type { Projects } from "@devbox/daemon/deploy/projects.ts";
import { PROXY_NETWORK } from "@devbox/daemon/deploy/proxy.ts";
import type { Host } from "@devbox/machine/host.ts";
import {
  ALREADY_LIVE,
  DEPLOY_RUNNING,
  DOMAIN_TAKEN,
  NO_DOCKER,
  NO_PROJECT,
  NOT_KEPT,
  Project,
  PROJECT_REFUSED,
  ProjectLog,
  REMOVE_UNFINISHED,
} from "@devbox/machine/project.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import {
  KEY_HEADER,
  publicKeyOf,
  ROOT_OPS,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import type { Fields, RootOp } from "@devbox/machine/signed.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { DateTime, Effect, Schema } from "effect";
import type { FileSystem } from "effect";
import { TestClock } from "effect/testing";

import { withDocker } from "./support/docker.ts";
import type { Behaviour, FakeDocker } from "./support/docker.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { runWith } from "./support/run.ts";

const HUB_KEY = generateKeyPairSync("ed25519").privateKey;

const URL = "https://github.com/example/web";

const WEB = {
  name: "web",
  source: { kind: "repo", url: URL, branch: "main" },
  port: 3000,
  health: "/healthz",
  domains: ["app.example.com"],
  https: true,
} satisfies ProjectSpec;

const commitOf = (version: string) => version.repeat(40);

const push = (
  docker: FakeDocker,
  version: string,
  behaviour: Behaviour = "well",
  url = URL
) => {
  docker.branches.set(`${url}.git refs/heads/main`, commitOf(version));
  docker.behaviours.set(commitOf(version), behaviour);
};

const serverWith = () => {
  const m = makeMachine({ uid: 0, systemd: true });
  const etc = path.join(m.base, "etc/devbox");
  const state = path.join(m.base, "var/lib/devboxd");
  const docker = withDocker(m, state);
  push(docker, "a");

  return { m, docker, etc, state };
};

type Server = ReturnType<typeof serverWith>;

const ListedProject = Schema.Struct({ project: Project });

const aSecond = Effect.andThen(
  Effect.promise(async () => {
    await Bun.sleep(1);
  }),
  TestClock.adjust(1000)
);

const hubOf = (answer: ReturnType<typeof answerer>) => {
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
    Effect.map(
      log({ project: name }),
      ({ text }) => readJson(ListedProject, text).project
    );

  const settled = (name = "web") =>
    Effect.gen(function* () {
      for (let round = 0; round < 400; round += 1) {
        yield* aSecond;
        const now = yield* project(name);

        if (now.deployment.next === null && round > 40) {
          return now;
        }
      }

      throw new Error(`${name} was still on its way`);
    });

  return { ask, deploy, log, project, rollBack, settle, settled };
};

type Hub = ReturnType<typeof hubOf> & Pick<Projects, "changed">;

const daemon = async <A, E>(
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

      const answer = answerer({
        ops,
        projects,
        trust: [publicKeyOf(HUB_KEY)],
        log: actionLogFile(m.base),
      });

      return yield* use({ ...hubOf(answer), changed: projects.changed });
    }).pipe(Effect.scoped, Effect.provide(TestClock.layer()))
  );

  return { value, err };
};

const deployed = async (server: Server, spec: ProjectSpec = WEB) =>
  await daemon(server, (hub) =>
    Effect.andThen(hub.settle(spec), hub.settled(spec.name))
  );

const runningOn = (docker: FakeDocker) =>
  [...docker.containers]
    .flatMap(([name, { running }]) => (running ? [name] : []))
    .toSorted();

const errorIn = (text: string) =>
  readJson(Schema.Struct({ error: Schema.String }), text).error;

describe("a project a hub sets up", () => {
  test("is built from the branch's commit, passes its check, and only then gets its visitors", async () => {
    const server = serverWith();
    const { value } = await deployed(server);

    expect(value.deployment).toEqual({ live: "1", kept: null, next: null });
    expect(value.running).toBe(true);
    expect(value.releases[0]).toMatchObject({
      id: "1",
      of: commitOf("a"),
      askedBy: "octocat",
      outcome: "deployed",
      step: null,
      why: null,
    });
    expect([...server.docker.sites]).toEqual([
      ["app.example.com", "devbox-web-1:3000"],
    ]);

    const did = server.m.calls.map((argv) => argv.join(" "));
    const built = did.findIndex((line) => line.includes("docker build"));
    const reloaded = did.findIndex((line) => line.includes("caddy reload"));

    expect(did[built]).toEndWith(`${URL}.git#${commitOf("a")}`);
    expect(reloaded).toBeGreaterThan(built);
    expect(
      server.m.requests.map(({ url }) => new globalThis.URL(url).pathname)
    ).toContain("/healthz");
  });

  test("runs in a container with no port or directory of the machine's, which docker starts again once it is live", async () => {
    const server = serverWith();
    await deployed(server);
    const container = server.docker.containers.get("devbox-web-1");

    expect(container?.restart).toBe("unless-stopped");
    expect(container?.args).toContain("no-new-privileges");

    for (const flag of ["--publish", "-p", "--volume", "-v", "--privileged"]) {
      expect(container?.args).not.toContain(flag);
    }
  });

  test("runs an image by the digest it had when it was asked for", async () => {
    const server = serverWith();
    const digest = `ghcr.io/example/web@sha256:${"d".repeat(64)}`;
    server.docker.registry.set("ghcr.io/example/web:1", digest);

    const { value } = await deployed(server, {
      ...WEB,
      source: { kind: "image", image: "ghcr.io/example/web:1" },
    });

    expect(value.releases[0]?.of).toBe(digest);
    expect(value.deployment.live).toBe("1");
  });

  test("deploys the same image again by the digest its registry knows", async () => {
    const server = serverWith();
    const digest = `ghcr.io/example/web@sha256:${"d".repeat(64)}`;
    server.docker.registry.set("ghcr.io/example/web:1", digest);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle({
          ...WEB,
          source: { kind: "image", image: "ghcr.io/example/web:1" },
        });
        yield* hub.settled();
        yield* hub.deploy();

        return yield* hub.settled();
      })
    );

    expect(value.deployment.live).toBe("2");
    expect(value.releases.map(({ of }) => of)).toEqual([digest, digest]);
  });

  test("leaves the image's tag on the machine only where it was there before", async () => {
    const FROM_IMAGE = {
      ...WEB,
      source: { kind: "image", image: "ghcr.io/example/web:1" },
    } satisfies ProjectSpec;

    const tagsWith = async (before: readonly string[]) => {
      const server = serverWith();
      const digest = `ghcr.io/example/web@sha256:${"d".repeat(64)}`;
      server.docker.registry.set("ghcr.io/example/web:1", digest);

      for (const image of before) {
        server.docker.images.set(image, digest);
      }

      const { value } = await deployed(server, FROM_IMAGE);
      expect(value.deployment.live).toBe("1");

      return [...server.docker.images.keys()].filter((name) =>
        name.endsWith("web:1")
      );
    };

    expect(await tagsWith([])).toEqual(["devbox/web:1"]);
    expect(await tagsWith(["ghcr.io/example/web:1"])).toEqual([
      "ghcr.io/example/web:1",
      "devbox/web:1",
    ]);
  });

  test("is refused, and nothing is written, while docker does not answer", async () => {
    const server = serverWith();
    server.docker.answers = false;
    const { value } = await daemon(server, (hub) => hub.settle(WEB));

    expect([value.status, errorIn(value.text)]).toEqual([409, NO_DOCKER]);
    expect(existsSync(path.join(server.state, "projects"))).toBe(false);
  });

  test("is refused on a domain another project answers on, and the other keeps it", async () => {
    const server = serverWith();
    await deployed(server);

    const { value } = await daemon(server, (hub) =>
      hub.settle({ ...WEB, name: "other" })
    );

    expect([value.status, errorIn(value.text)]).toEqual([409, DOMAIN_TAKEN]);
    expect([...server.docker.sites.values()]).toEqual(["devbox-web-1:3000"]);
  });

  test("changes its port and domains with a release of its own, which a rollback takes back", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(WEB);
        yield* hub.settled();
        yield* hub.settle({ ...WEB, port: 8080, domains: ["new.example.com"] });
        yield* hub.settled();
        const after = [...server.docker.sites];
        yield* hub.rollBack("1");
        yield* hub.settled();

        return { after, back: [...server.docker.sites] };
      })
    );

    expect(value).toEqual({
      after: [["new.example.com", "devbox-web-2:8080"]],
      back: [["app.example.com", "devbox-web-3:3000"]],
    });
  });

  test("shows a certificate as waiting until Caddy holds it, and as off without https", async () => {
    const server = serverWith();
    const waiting = await deployed(server);
    server.docker.certificates.add("app.example.com");
    const valid = await daemon(server, (hub) => hub.project());
    const plain = serverWith();
    const off = await deployed(plain, { ...WEB, https: false });

    expect(
      [waiting, valid, off].map(({ value }) => value.domains[0]?.certificate)
    ).toEqual(["waiting", "valid", "off"]);
    expect([...plain.docker.sites.keys()]).toEqual(["http://app.example.com"]);
  });
});

describe("a deploy of a project", () => {
  test("replaces the live release, stops the old one and keeps its image", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b");

    const { value } = await daemon(server, (hub) =>
      Effect.andThen(hub.deploy(), hub.settled())
    );

    expect(value.deployment).toEqual({ live: "2", kept: "1", next: null });
    expect(value.releases.map(({ of }) => of)).toEqual([
      commitOf("b"),
      commitOf("a"),
    ]);
    expect(runningOn(server.docker)).toEqual(["devbox-proxy", "devbox-web-2"]);
    expect([...server.docker.images.keys()].toSorted()).toEqual([
      "devbox/web:1",
      "devbox/web:2",
    ]);
  });

  const BROKEN = [
    ["does not build", "unbuildable", "build", "did not build"],
    ["exits as it starts", "exits", "start", "exited with code 3 each"],
    ["answers 500", "answers-500", "check", "/healthz answered 500 for 60"],
  ] as const;

  test.each(BROKEN)(
    "that %s fails with the reason, and visitors stay where they were",
    async (_, behaviour, step, why) => {
      const server = serverWith();
      await deployed(server);
      push(server.docker, "b", behaviour);

      const { value } = await daemon(server, (hub) =>
        Effect.andThen(hub.deploy(), hub.settled())
      );

      expect(value.deployment).toEqual({ live: "1", kept: null, next: null });
      expect(value.releases[0]).toMatchObject({ step, outcome: "failed" });
      expect(value.releases[0]?.why).toContain(why);
      expect(runningOn(server.docker)).toEqual([
        "devbox-proxy",
        "devbox-web-1",
      ]);
      expect([...server.docker.sites.values()]).toEqual(["devbox-web-1:3000"]);
    }
  );

  test("that fails leaves what its container last said in its log, for whoever fixes it", async () => {
    const server = serverWith();
    server.docker.said = "Error: DATABASE_URL is not set\n";
    push(server.docker, "a", "exits");

    const { value } = await daemon(server, (hub) =>
      Effect.andThen(Effect.andThen(hub.settle(WEB), hub.settled()), hub.log())
    );

    const { lines } = readJson(ProjectLog, value.text);

    expect(lines).toContain("Error: DATABASE_URL is not set");
    expect(lines.at(-1)).toStartWith("Failed: the container exited");
  });

  test("whose first release cannot take port 80 says so, and a later one works once it can", async () => {
    const server = serverWith();
    server.docker.portHeld = true;
    const first = await deployed(server);
    server.docker.portHeld = false;

    const second = await daemon(server, (hub) =>
      Effect.andThen(hub.deploy(), hub.settled())
    );

    expect(first.value.releases[0]?.why).toContain("0.0.0.0:80");
    expect(first.value.releases[0]?.step).toBe("switch");
    expect(second.value.deployment.live).toBe("2");
  });

  test("is refused while another is on its way, and so is a removal", async () => {
    const server = serverWith();
    push(server.docker, "a", "answers-500");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(WEB);

        return [
          yield* hub.deploy(),
          yield* hub.settle(WEB),
          yield* hub.ask("remove-project", { project: "web" }),
        ].map(({ status, text }) => [status, errorIn(text)]);
      })
    );

    expect(value).toEqual([
      [409, DEPLOY_RUNNING],
      [409, DEPLOY_RUNNING],
      [409, DEPLOY_RUNNING],
    ]);
  });

  test("back to the release before builds nothing, and any other release is refused", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.deploy();
        yield* hub.settled();
        const builds = server.m.calls.length;
        const live = yield* hub.rollBack("2");
        const gone = yield* hub.rollBack("7");
        yield* hub.rollBack("1");
        const project = yield* hub.settled();
        const since = server.m.calls.slice(builds);

        return {
          project,
          refused: [errorIn(live.text), errorIn(gone.text)],
          built: since.filter((argv) => argv.includes("build")).length,
        };
      })
    );

    expect(value.refused).toEqual([ALREADY_LIVE, NOT_KEPT]);
    expect(value.built).toBe(0);
    expect(value.project.deployment).toEqual({
      live: "3",
      kept: "2",
      next: null,
    });
    expect([...server.docker.sites.values()]).toEqual(["devbox-web-3:3000"]);
  });

  test("is a release of its own, and leaves what the history says of the others as it was", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.deploy();
        const before = yield* hub.settled();
        yield* hub.rollBack("1");
        const after = yield* hub.settled();

        return { after, before };
      })
    );

    const [rollback, ...others] = value.after.releases;

    expect(rollback).toMatchObject({
      id: "3",
      of: commitOf("a"),
      back: "1",
      outcome: "deployed",
    });
    expect(others).toEqual([...value.before.releases]);
  });
});

describe("what a machine reports of its projects", () => {
  test("is what the project was last set to, beside what is live, when the change to it failed", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b", "exits");

    const changed: ProjectSpec = {
      ...WEB,
      port: 8080,
      domains: ["new.example.com"],
    };

    const { value } = await deployed(server, changed);

    expect(value.deployment.live).toBe("1");
    expect(value.port).toBe(WEB.port);
    expect(value.domains.map(({ name }) => name)).toEqual([...WEB.domains]);
    expect(value.spec).toEqual(changed);
  });

  test("changes when a project is asked for, deployed and removed, and not while it only runs", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        let changes = 0;

        yield* Effect.forkChild(
          Effect.forever(
            Effect.tap(hub.changed, () =>
              Effect.sync(() => {
                changes += 1;
              })
            )
          )
        );

        const since = <A, E, R>(during: Effect.Effect<A, E, R>) =>
          Effect.gen(function* () {
            const before = changes;
            yield* during;

            return changes - before;
          });

        const asked = yield* since(Effect.andThen(hub.settle(WEB), aSecond));
        const ended = yield* since(hub.settled());
        const running = yield* since(hub.settled());

        const removed = yield* since(
          Effect.andThen(
            hub.ask("remove-project", { project: "web", by: "octocat" }),
            Effect.repeat(aSecond, { times: 60 })
          )
        );

        return { running, all: [asked, ended, removed].map((n) => n > 0) };
      })
    );

    expect(value).toEqual({ all: [true, true, true], running: 0 });
  });
});

const killedAt = async (at: number) => {
  const server = serverWith();
  await deployed(server);
  push(server.docker, "b");
  const { respond } = server.m;
  let left = at;

  server.m.respond = (argv) => {
    left -= 1;

    if (left <= 0) {
      throw new Error("killed");
    }

    return respond(argv);
  };

  await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* hub.deploy().pipe(Effect.catchDefect(() => Effect.void));

      for (let round = 0; round < 40; round += 1) {
        yield* aSecond;
      }
    })
  );

  server.m.respond = respond;
  const { value } = await daemon(server, (hub) => hub.settled());

  return {
    wasKilled: left <= 0,
    releases: value.releases.length,
    live: value.deployment.live,
    running: runningOn(server.docker),
    sites: [...server.docker.sites.values()],
  };
};

describe("a devboxd that stops", () => {
  test("anywhere in a deploy goes on from there, and ends as one that did not", async () => {
    const all = await Promise.all(
      Array.from({ length: 60 }, async (_, i) => await killedAt(i + 1))
    );

    const cutOff = all.filter(
      ({ releases, wasKilled }) => wasKilled && releases === 2
    );

    expect(cutOff.length).toBeGreaterThan(30);

    for (const { live, running, sites } of cutOff) {
      expect({ live, running, sites }).toEqual({
        live: "2",
        running: ["devbox-proxy", "devbox-web-2"],
        sites: ["devbox-web-2:3000"],
      });
    }
  });

  test("starts the live release again when its container is gone, with no deploy", async () => {
    const server = serverWith();
    await deployed(server);
    server.docker.containers.delete("devbox-web-1");
    server.docker.networks.get("devbox-web")?.delete("devbox-web-1");
    const { value } = await daemon(server, (hub) => hub.settled());

    expect(value.running).toBe(true);
    expect(value.releases).toHaveLength(1);
    expect(server.docker.containers.get("devbox-web-1")?.restart).toBe(
      "unless-stopped"
    );
  });

  test("says which record it cannot read, and runs the others", async () => {
    const server = serverWith();
    await deployed(server);
    writeFileSync(path.join(server.state, "projects/broken.json"), "{");
    const { err, value } = await daemon(server, (hub) => hub.project());

    expect(err).toContain("cannot read the project in broken.json");
    expect(value.deployment.live).toBe("1");
  });
});

describe("a live release whose image is gone", () => {
  test("is built again from the same commit, and never pulled by its name here", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b");
    server.docker.containers.delete("devbox-web-1");
    server.docker.networks.get("devbox-web")?.delete("devbox-web-1");
    server.docker.images.clear();
    const { err, value } = await daemon(server, (hub) => hub.settled());

    expect(err).not.toContain("stranger");
    expect(value.running).toBe(true);
    expect(server.docker.images.get("devbox/web:1")).toBe(commitOf("a"));
  });
});

describe("a live release that exits", () => {
  test("is docker's to start again, so devboxd leaves its container and its log", async () => {
    const server = serverWith();
    await deployed(server);
    const container = server.docker.containers.get("devbox-web-1");

    if (container === undefined) {
      throw new Error("the project has no container");
    }

    container.running = false;
    container.restarting = true;
    const before = server.m.calls.length;
    const { value } = await daemon(server, (hub) => hub.settled());

    expect(value.running).toBe(false);
    expect(server.docker.containers.get("devbox-web-1")).toBe(container);
    expect(
      server.m.calls.slice(before).filter((argv) => argv.includes("run"))
    ).toEqual([]);
  });
});

describe("two projects on one machine", () => {
  test("set up at once share one proxy, and each gets its own visitors", async () => {
    const server = serverWith();

    const other = {
      ...WEB,
      name: "other",
      domains: ["other.example.com"],
    } satisfies ProjectSpec;

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(WEB);
        yield* hub.settle(other);
        yield* hub.settled();
        yield* hub.settled("other");
      })
    );

    expect(Object.fromEntries(server.docker.sites)).toEqual({
      "app.example.com": "devbox-web-1:3000",
      "other.example.com": "devbox-other-1:3000",
    });
    expect(
      server.m.calls.filter(
        (argv) => argv[1] === "run" && argv.includes("devbox-proxy")
      )
    ).toHaveLength(1);
  });

  test("have their networks sort after the proxy's, where docker publishes its ports", async () => {
    const server = serverWith();
    await deployed(server, { ...WEB, name: "0" });

    expect([...server.docker.networks.keys()].toSorted()[0]).toBe(
      PROXY_NETWORK
    );
  });
});

describe("a release that keeps exiting", () => {
  test("is given up once it was started as often as one deploy may", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b");
    const { answer } = server.m;

    server.m.answer = (url, request) => {
      const answered = answer(url, request);
      const next = server.docker.containers.get("devbox-web-2");

      if (next !== undefined) {
        next.running = false;
      }

      return answered;
    };

    const { value } = await daemon(server, (hub) =>
      Effect.andThen(hub.deploy(), hub.settled())
    );

    expect(value.deployment.live).toBe("1");
    expect(value.releases[0]?.why).toContain(`${MAX_STARTS} times`);
    expect([...server.docker.sites.values()]).toEqual(["devbox-web-1:3000"]);
  });
});

describe("a project a hub removes", () => {
  test("leaves nothing of it on the machine but the env file a person wrote", async () => {
    const server = serverWith();
    const env = path.join(server.etc, "projects/web.env");
    mkdirSync(path.dirname(env), { recursive: true });
    writeFileSync(env, "TOKEN=hush-hush\n");
    await deployed(server);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const removed = yield* hub.ask("remove-project", { project: "web" });
        const after = yield* hub.log();

        return { removed, after };
      })
    );

    expect(value.removed.text).toBe('{"removed":"web"}');
    expect([value.after.status, errorIn(value.after.text)]).toEqual([
      404,
      NO_PROJECT,
    ]);
    expect(runningOn(server.docker)).toEqual(["devbox-proxy"]);
    expect([...server.docker.images.keys()]).toEqual([]);
    expect([...server.docker.networks.keys()]).toEqual([PROXY_NETWORK]);
    expect([...server.docker.sites]).toEqual([]);
    expect(existsSync(path.join(server.state, "projects/web.json"))).toBe(
      false
    );
    expect(existsSync(path.join(server.state, "projects/web"))).toBe(false);
    expect(existsSync(env)).toBe(true);
  });
});

describe("a removal that was cut off", () => {
  test("goes on when devboxd starts again, and the project never comes back", async () => {
    const server = serverWith();
    await deployed(server);
    const { respond } = server.m;

    server.m.respond = (argv) =>
      argv[1] === "network" && argv[2] === "rm"
        ? { code: 1, stdout: "", stderr: "Error: it has active endpoints" }
        : respond(argv);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const removed = yield* hub.ask("remove-project", { project: "web" });
        const deploy = yield* hub.deploy();

        return [removed, deploy].map(({ text }) => errorIn(text));
      })
    );

    server.m.respond = respond;

    const after = await daemon(server, (hub) =>
      Effect.gen(function* () {
        for (let round = 0; round < 40; round += 1) {
          yield* aSecond;
        }

        return yield* hub.log();
      })
    );

    expect(value).toEqual([REMOVE_UNFINISHED, REMOVE_UNFINISHED]);
    expect(errorIn(after.value.text)).toBe(NO_PROJECT);
    expect(runningOn(server.docker)).toEqual(["devbox-proxy"]);
    expect(existsSync(path.join(server.state, "projects/web.json"))).toBe(
      false
    );
  });
});

describe("what a hub reads of a project", () => {
  const WRONG = [
    ["a key pasted over many lines", "KEY=begin\nQUJDhushhush\n"],
    ["a value with no name", "=hushhush\n"],
    ["a name with a space in it", "MY hushhush=1\n"],
  ] as const;

  test.each(WRONG)(
    "names the line and not the text of an env file with %s",
    async (_, text) => {
      const server = serverWith();
      const env = path.join(server.etc, "projects/web.env");
      mkdirSync(path.dirname(env), { recursive: true });
      writeFileSync(env, text);
      const { err, value } = await deployed(server);

      expect(value.releases[0]?.why).toContain("web.env is not NAME=value");
      expect(value.secrets).toEqual([]);
      expect(err + JSON.stringify(value)).not.toContain("hushhush");
    }
  );

  test("is the log of a rollback once it ended", async () => {
    const server = serverWith();
    await deployed(server);
    push(server.docker, "b");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.deploy();
        yield* hub.settled();
        yield* hub.rollBack("1");
        yield* hub.settled();

        return yield* hub.log();
      })
    );

    expect(readJson(ProjectLog, value.text).release).toBe("3");
  });

  test("names its secrets and never holds a value, and its files open for root alone", async () => {
    const server = serverWith();
    const env = path.join(server.etc, "projects/web.env");
    mkdirSync(path.dirname(env), { recursive: true });
    writeFileSync(env, "# the shop\nTOKEN=hush-hush\nDEBUG=\n");
    const { value } = await deployed(server);
    const record = path.join(server.state, "projects/web.json");

    expect(value.secrets).toEqual(["TOKEN", "DEBUG"]);
    expect(JSON.stringify(value)).not.toContain("hush-hush");
    expect(server.docker.containers.get("devbox-web-1")?.args).toContain(env);
    expect(readFileSync(record, "utf-8")).not.toContain("hush-hush");
    expect(statSync(record).mode % 0o1000).toBe(0o600);
    expect(readFileSync(actionLogFile(server.m.base), "utf-8")).not.toContain(
      "hush-hush"
    );
  });

  test("fits its container's lines in one frame, without the secrets in them", async () => {
    const server = serverWith();
    await deployed(server);
    server.docker.said = [
      `Authorization: Bearer ${"s3cr3t".repeat(8)}`,
      ...Array.from({ length: 150 }, (_, i) => `${i} ${"é".repeat(300)}`),
      `Authorization: Bearer ${"s3cr3t".repeat(8)}`,
    ].join("\n");

    const { value } = await daemon(server, (hub) =>
      hub.log({ log: "app", lines: "200" })
    );

    const read = readJson(ProjectLog, value.text);

    expect(read.cut).toBe(true);
    expect(read.release).toBe("1");
    expect(read.lines.at(-2)).toStartWith("149 ");
    expect(value.text).not.toContain("s3cr3t");
    expect(new TextEncoder().encode(value.frame).length).toBeLessThanOrEqual(
      MAX_FRAME_BYTES
    );
  });

  test("is not in the action log, which holds every request that changes a project", async () => {
    const server = serverWith();
    await deployed(server);
    const text = readFileSync(actionLogFile(server.m.base), "utf-8");

    expect(text).toContain('"op":"project"');
    expect(text).toContain("release 1 of web is on its way");
    expect(text).not.toContain("project-log");
  });
});

describe("a request about a project", () => {
  test("is refused on a machine whose daemon.json does not allow it", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) => hub.settle(WEB), [
      "reboot",
    ]);

    expect(value.status).toBe(403);
    expect(server.m.calls).toEqual([]);
  });

  const repo = (url: string, branch = "main") => ({
    ...WEB,
    source: { kind: "repo" as const, url, branch },
  });

  const image = (named: string) => ({
    ...WEB,
    source: { kind: "image" as const, image: named },
  });

  const UNSAFE: readonly (readonly [string, ProjectSpec])[] = [
    ["a name that is a flag", { ...WEB, name: "--privileged" }],
    ["a name with a path in it", { ...WEB, name: "../etc" }],
    ["a name with a newline after it", { ...WEB, name: "web\n" }],
    ["an image that is a flag", image("--volume=/:/host")],
    ["an image with a space", image("a b")],
    ["a repo git would run a command for", repo("ext::sh -c id")],
    ["a repo on the machine's own disk", repo("file:///etc")],
    ["a repo with a login in it", repo("https://me:pass@example.com/a")],
    ["a repo with a fragment", repo("https://example.com/a#main:etc")],
    ["a repo path that climbs", repo("https://example.com/../a")],
    ["a branch that is a flag", repo(URL, "--upload-pack=id")],
    ["a branch that climbs", repo(URL, "a/../b")],
    [
      "a domain that closes the Caddyfile's block",
      { ...WEB, domains: ["a.example.com {\n}\n:80"] },
    ],
    ["a domain that is a wildcard", { ...WEB, domains: ["*.example.com"] }],
    ["a health path with a host in it", { ...WEB, health: "@other.example/" }],
    ["a health path with a line break", { ...WEB, health: "/a\nb" }],
    ["port 0", { ...WEB, port: 0 }],
    [
      "six domains",
      { ...WEB, domains: ["a.co", "b.co", "c.co", "d.co", "e.co", "f.co"] },
    ],
  ];

  test.each(UNSAFE)("with %s runs nothing", async (_, spec) => {
    const server = serverWith();
    const { value } = await daemon(server, (hub) => hub.settle(spec));

    expect([value.status, errorIn(value.text)]).toEqual([400, PROJECT_REFUSED]);
    expect(server.m.calls).toEqual([]);
  });
});
