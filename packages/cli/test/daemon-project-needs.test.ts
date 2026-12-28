import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { FOLLOW_MS, restOf } from "@devbox/daemon/deploy/projects.ts";
import {
  DOMAIN_TAKEN,
  NO_PROJECT,
  SECRET_EMPTY,
  SECRET_MANY_LINES,
  SECRET_REFUSED,
  SECRET_UNOPENED,
} from "@devbox/machine/project.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { newSealKey, seal } from "@devbox/machine/seal.ts";
import { Effect } from "effect";

import {
  aSecond,
  commitOf,
  daemon,
  deployed,
  errorIn,
  goBy,
  push,
  serverWith,
  URL,
  WEB,
} from "./support/projects.ts";
import type { Server } from "./support/projects.ts";

const PRIVATE_URL = "git@git.example.com:example/web";

const PRIVATE: ProjectSpec = {
  ...WEB,
  source: { kind: "repo", url: PRIVATE_URL, branch: "main", follow: true },
};

const following = (branch: string) =>
  ({
    ...WEB,
    source: { ...WEB.source, branch, follow: true },
  }) satisfies ProjectSpec;

const FOLLOWING = following("main");

const envOf = (server: Server) => path.join(server.etc, "projects/web.env");

const minutes = (many: number) => Effect.repeat(aSecond, { times: 60 * many });

describe("a private repo", () => {
  test("is refused to a machine whose key is not at the git host yet, and the project says which key", async () => {
    const server = serverWith();
    push(server.docker, "a", "well", PRIVATE_URL);
    const { value } = await deployed(server, PRIVATE);

    expect(value.deployment.live).toBeNull();
    expect(value.releases[0]).toMatchObject({ step: "build", of: null });
    expect(value.releases[0]?.why).toContain("deploy key");
    expect(value.deployKey).toMatch(/^ssh-ed25519 \S+ devbox-web$/u);
  });

  test("deploys by itself once its key is there, and leaves none of its code or git's on the disk", async () => {
    const server = serverWith();
    push(server.docker, "a", "well", PRIVATE_URL);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(PRIVATE);
        const { deployKey } = yield* hub.settled();
        server.docker.letIn.add(deployKey ?? "");
        yield* minutes(2);

        return yield* hub.settled();
      })
    );

    expect(value.deployment.live).toBe("2");
    expect(value.releases[0]).toMatchObject({
      askedBy: "a push",
      of: commitOf("a"),
    });
    expect(readdirSync(path.join(server.state, "build"))).toEqual([]);
  });

  test("is read with a key root alone reads, kept over a restart and gone with the project", async () => {
    const server = serverWith();
    push(server.docker, "a", "well", PRIVATE_URL);
    const first = await deployed(server, PRIVATE);
    const keys = path.join(server.state, "keys");

    expect(statSync(keys).mode % 0o1000).toBe(0o700);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const again = yield* hub.project();
        yield* hub.ask("remove-project", { project: "web", by: "octocat" });

        return again.deployKey;
      })
    );

    expect(value).toBe(first.value.deployKey);
    expect(readdirSync(keys)).toEqual([]);
  });

  test("a public repo is read with no key", async () => {
    const server = serverWith();
    const { value } = await deployed(server);

    expect(value.deployKey).toBeNull();
    expect(existsSync(path.join(server.state, "keys"))).toBe(false);
  });
});

const followedAfter = async (first: ProjectSpec, second: ProjectSpec) => {
  const server = serverWith();

  const { value } = await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* hub.settle(first);
      yield* hub.settled();
      yield* hub.settle(second);
      yield* hub.settled();
      yield* hub.rollBack("1");
      yield* hub.settled();
      push(server.docker, "b");
      yield* minutes(4);

      return yield* hub.project();
    })
  );

  return value.releases[0]?.askedBy;
};

const triesIn = ({ m }: Server) =>
  m.calls.filter((argv) => argv.includes("ls-remote")).length;

describe("a project that follows its branch", () => {
  test("starts on a push within 25 seconds", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* hub.settled();
        yield* goBy(20);
        push(server.docker, "b");
        yield* goBy(25);

        return yield* hub.project();
      })
    );

    expect(value.releases[0]).toMatchObject({
      askedBy: "a push",
      of: commitOf("b"),
    });
  });

  test("whose repo refuses its key is asked less and less often", async () => {
    const server = serverWith();
    push(server.docker, "a", "well", PRIVATE_URL);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(PRIVATE);
        yield* hub.settled();
        const before = triesIn(server);
        yield* minutes(12);
        const early = triesIn(server) - before;
        yield* minutes(12);

        return { early, late: triesIn(server) - before - early };
      })
    );

    expect(value.early).toBeLessThanOrEqual(6);
    expect(value.late).toBeGreaterThanOrEqual(2);
    expect(value.late).toBeLessThanOrEqual(3);
  });

  test("whose repo refused its key is read at once when asked to deploy, and sees the next push as soon as any", async () => {
    const server = serverWith();
    push(server.docker, "a", "well", PRIVATE_URL);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(PRIVATE);
        const { deployKey } = yield* hub.settled();
        yield* minutes(20);
        server.docker.letIn.add(deployKey ?? "");
        yield* hub.deploy();
        yield* goBy(20);
        const asked = yield* hub.project();
        push(server.docker, "b", "well", PRIVATE_URL);
        yield* goBy(35);

        return { asked, pushed: yield* hub.project() };
      })
    );

    expect(value.asked.deployment.live).toBe("2");
    expect(value.pushed.releases[0]).toMatchObject({
      askedBy: "a push",
      of: commitOf("b"),
    });
  });

  test("starts from the shortest wait again after one good read", async () => {
    const server = serverWith();
    const { respond } = server.m;

    const isDown = (down: boolean) => {
      server.m.respond = (argv, env) =>
        down && argv.includes("ls-remote")
          ? { code: 128, stdout: "", stderr: "fatal: unable to access" }
          : respond(argv, env);
    };

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* hub.settled();
        isDown(true);
        yield* minutes(20);
        isDown(false);
        yield* minutes(5);
        isDown(true);
        yield* goBy(25);
        isDown(false);
        push(server.docker, "b");
        yield* goBy(65);

        return yield* hub.project();
      })
    );

    expect(value.releases[0]?.askedBy).toBe("a push");
  });

  test("whose key is made anew on the machine is read within half a minute", async () => {
    const server = serverWith();
    push(server.docker, "a", "well", PRIVATE_URL);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(PRIVATE);
        yield* hub.settled();
        yield* minutes(20);
        const key = "ssh-ed25519 made-anew devbox-web";
        writeFileSync(path.join(server.state, "keys", "web.pub"), `${key}\n`);
        server.docker.letIn.add(key);
        yield* goBy(30);

        return yield* hub.project();
      })
    );

    expect(value.releases[0]?.askedBy).toBe("a push");
  });

  test("is read less often the more there are, 50 times a minute for all together at the most", () => {
    const readsAMinute = [1, 16, 30, 50].map(
      (followed) => (followed * 60_000) / restOf(followed)
    );

    expect(restOf(0)).toBe(FOLLOW_MS.most);
    expect(restOf(1)).toBe(FOLLOW_MS.least);
    expect(restOf(500)).toBe(FOLLOW_MS.most);
    expect(Math.max(...readsAMinute)).toBeLessThanOrEqual(50);
  });

  test("deploys a new commit once, and tries one that failed no more", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* hub.settled();
        push(server.docker, "b");
        yield* minutes(4);
        const pushed = yield* hub.project();
        push(server.docker, "c", "exits");
        yield* minutes(4);

        return { pushed, broken: yield* hub.project() };
      })
    );

    expect(value.pushed.releases.map(({ of }) => of)).toEqual([
      commitOf("b"),
      commitOf("a"),
    ]);
    expect(value.broken.deployment.live).toBe("2");
    expect(value.broken.releases.map(({ outcome }) => outcome)).toEqual([
      "failed",
      "deployed",
      "deployed",
    ]);
  });

  test("leaves a rollback alone until the next commit", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* hub.settled();
        push(server.docker, "b");
        yield* minutes(3);
        yield* hub.rollBack("1");
        yield* minutes(4);
        const back = yield* hub.project();
        push(server.docker, "c");
        yield* minutes(3);

        return { back, next: yield* hub.project() };
      })
    );

    expect(value.back.deployment.live).toBe("3");
    expect(value.next.releases[0]).toMatchObject({
      id: "4",
      of: commitOf("c"),
      outcome: "deployed",
    });
  });

  test("is not fooled by a branch whose name ends in its own", async () => {
    const server = serverWith();
    server.docker.branches.set(
      `${URL}.git refs/heads/a/refs/heads/main`,
      commitOf("e")
    );

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* minutes(3);

        return yield* hub.settled();
      })
    );

    expect(value.releases.map(({ of }) => of)).toEqual([commitOf("a")]);
  });

  test("keeps a rollback to another branch until that branch moves", async () => {
    const server = serverWith();
    server.docker.branches.set(`${URL}.git refs/heads/next`, commitOf("b"));

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* hub.settled();
        push(server.docker, "c");
        yield* hub.settle(following("next"));
        yield* hub.settled();
        yield* hub.rollBack("1");
        yield* minutes(4);
        const back = yield* hub.project();
        push(server.docker, "d");
        yield* minutes(3);

        return { back, next: yield* hub.project() };
      })
    );

    expect(value.back.releases[0]).toMatchObject({ id: "3", back: "1" });
    expect(value.next.releases[0]).toMatchObject({
      id: "4",
      of: commitOf("d"),
      outcome: "deployed",
    });
  });

  test("follows or not as it was last set, whatever a rollback goes back to", async () => {
    expect(await followedAfter(FOLLOWING, WEB)).toBe("octocat");
    expect(await followedAfter(WEB, FOLLOWING)).toBe("a push");
  });

  test("says why a push was not deployed when another project took its domain", async () => {
    const server = serverWith();

    const moved: ProjectSpec = {
      ...FOLLOWING,
      domains: ["new.example.com"],
    };

    const other = "https://github.com/example/other";
    server.docker.branches.set(`${other}.git refs/heads/main`, commitOf("e"));

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(FOLLOWING);
        yield* hub.settled();
        push(server.docker, "b", "answers-500");
        yield* hub.settle(moved);
        yield* hub.settled();
        yield* hub.settle({
          ...WEB,
          name: "other",
          domains: moved.domains,
          source: { kind: "repo", branch: "main", follow: false, url: other },
        });
        yield* hub.settled("other");
        push(server.docker, "c");
        yield* minutes(4);

        return yield* hub.project();
      })
    );

    expect(value.releases.map(({ of, outcome }) => [of, outcome])).toEqual([
      [commitOf("c"), "failed"],
      [commitOf("b"), "failed"],
      [commitOf("a"), "deployed"],
    ]);
    expect(value.releases[0]?.why).toBe(DOMAIN_TAKEN);
  });

  test("deploys nothing by itself when it does not follow", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(WEB);
        yield* hub.settled();
        push(server.docker, "b");
        yield* minutes(4);

        return yield* hub.project();
      })
    );

    expect(value.releases).toHaveLength(1);
  });
});

describe("a folder that keeps its data", () => {
  const KEEPING: ProjectSpec = { ...WEB, data: ["/app/data"] };

  test("is one volume for every release, and stays when the project goes", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(KEEPING);
        yield* hub.settled();
        push(server.docker, "b");
        yield* hub.deploy();
        const project = yield* hub.settled();
        const args = server.docker.containers.get("devbox-web-2")?.args;
        yield* hub.ask("remove-project", { project: "web", by: "octocat" });

        return { args, project };
      })
    );

    const [folder] = value.project.data;

    expect(value.project.data).toHaveLength(1);
    expect(folder?.path).toBe("/app/data");
    expect(value.args).toContain(
      `type=volume,src=${folder?.volume},dst=/app/data`
    );
    expect([...server.docker.volumes.keys()]).toEqual([folder?.volume ?? ""]);
  });

  test("a folder taken off a project is not mounted, and is still said to be there", async () => {
    const server = serverWith();
    await deployed(server, KEEPING);
    const { value } = await deployed(server, WEB);

    expect(server.docker.containers.get("devbox-web-2")?.args).not.toContain(
      "--mount"
    );
    expect(value.data.map((folder) => folder.path)).toEqual(["/app/data"]);
  });
});

describe("a secret from the page", () => {
  const AT = { project: "web", name: "TOKEN" };

  const writing = async (
    server: Server,
    value: string,
    {
      at = AT,
      sentAs = AT,
      to,
    }: Partial<{
      readonly at: typeof AT;
      readonly sentAs: typeof AT;
      readonly to: string;
    }> = {}
  ) =>
    await daemon(server, (hub) =>
      Effect.gen(function* () {
        const { sealTo } = yield* hub.project();

        const sealed = yield* Effect.promise(
          async () => await seal(to ?? sealTo, at, value)
        );

        const said = yield* hub.ask("project-secret", { ...sentAs, sealed });

        return { said, project: yield* hub.project() };
      })
    );

  test("is written for the next container, among what a person wrote, and in no answer or log", async () => {
    const server = serverWith();
    await deployed(server);
    mkdirSync(path.dirname(envOf(server)), { recursive: true });
    writeFileSync(envOf(server), "# mine\nTOKEN=old\nDEBUG=1\n");
    const { err, value } = await writing(server, "hush = hush#1");

    expect(value.said.status).toBe(200);
    expect(value.project.secrets).toEqual(["TOKEN", "DEBUG"]);
    expect(readFileSync(envOf(server), "utf-8")).toBe(
      "# mine\nTOKEN=hush = hush#1\nDEBUG=1\n"
    );

    const log = readFileSync(actionLogFile(server.m.base), "utf-8");

    expect(log).toContain('"name":"TOKEN"');
    expect(log).toContain("<redacted>");
    expect(log + err + JSON.stringify(value)).not.toContain("hush");
  });

  test("makes a file root alone reads, and taking the secret out leaves the rest", async () => {
    const server = serverWith();
    await deployed(server);
    await writing(server, "one");
    await writing(server, "two", {
      at: { ...AT, name: "OTHER" },
      sentAs: { ...AT, name: "OTHER" },
    });

    expect(statSync(envOf(server)).mode % 0o1000).toBe(0o600);

    const { value } = await daemon(server, (hub) =>
      hub.ask("project-secret", AT)
    );

    expect(value.status).toBe(200);
    expect(readFileSync(envOf(server), "utf-8")).toBe("OTHER=two\n");
  });

  test("needs no file on a machine that runs no project", async () => {
    const server = serverWith();
    const { sealTo } = await newSealKey();
    const sealed = await seal(sealTo, { project: "web", name: "TOKEN" }, "one");

    const { value } = await daemon(server, (hub) =>
      hub.ask("project-secret", { project: "web", name: "TOKEN", sealed })
    );

    expect(value.status).toBe(404);
    expect(existsSync(path.join(server.state, "seal.json"))).toBe(false);

    await deployed(server);
    expect(existsSync(path.join(server.state, "seal.json"))).toBe(true);
  });

  test("is refused, and nothing is written, when it was sealed for another name or another machine", async () => {
    const server = serverWith();
    await deployed(server);
    const { sealTo } = await newSealKey();

    const moved = await writing(server, "one", {
      sentAs: { ...AT, name: "PATH" },
    });

    const elsewhere = await writing(server, "one", { to: sealTo });

    for (const { said } of [moved.value, elsewhere.value]) {
      expect([said.status, errorIn(said.text)]).toEqual([409, SECRET_UNOPENED]);
    }

    expect(existsSync(envOf(server))).toBe(false);
  });

  test("is refused where the file is not text, whose other values it would change", async () => {
    const server = serverWith();
    await deployed(server);
    const before = Buffer.from("PASS=caf\u00E9\n", "latin1");
    mkdirSync(path.dirname(envOf(server)), { recursive: true });
    writeFileSync(envOf(server), before);

    const { value } = await writing(server, "one");

    expect(value.said.status).toBe(500);
    expect(readFileSync(envOf(server))).toEqual(before);
  });

  test("is refused with nothing in it, and the one the project has stays", async () => {
    const server = serverWith();
    await deployed(server);
    await writing(server, "live_old_value");
    const before = readFileSync(envOf(server), "utf-8");
    const { value } = await writing(server, "");

    expect([value.said.status, errorIn(value.said.text)]).toEqual([
      400,
      SECRET_EMPTY,
    ]);
    expect(before).toContain("live_old_value");
    expect(readFileSync(envOf(server), "utf-8")).toBe(before);
  });

  test("is refused with a line break in it, which would set another", async () => {
    const server = serverWith();
    await deployed(server);
    const { value } = await writing(server, "one\nLD_PRELOAD=/x");

    expect([value.said.status, errorIn(value.said.text)]).toEqual([
      400,
      SECRET_MANY_LINES,
    ]);
    expect(existsSync(envOf(server))).toBe(false);
  });

  test("is refused by a name that is none, and for a project that is not there", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.all([
        hub.ask("project-secret", { project: "web", name: "A=B" }),
        hub.ask("project-secret", AT),
      ])
    );

    expect(value.map(({ status, text }) => [status, errorIn(text)])).toEqual([
      [400, SECRET_REFUSED],
      [404, NO_PROJECT],
    ]);
  });
});
