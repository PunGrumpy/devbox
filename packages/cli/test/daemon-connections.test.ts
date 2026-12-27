import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import {
  DATABASES_NETWORK,
  serverOf,
} from "@devbox/daemon/databases/docker.ts";
import { loginOf } from "@devbox/daemon/databases/logins.ts";
import { networkOf } from "@devbox/daemon/deploy/docker.ts";
import {
  ALREADY_CONNECTED,
  CONNECT_UNFINISHED,
  DATABASE_CONNECTED,
  DATABASE_DOWN,
  DATABASE_REFUSED,
  DATABASE_SETTLING,
  ENV_CONNECTED,
  ENV_TAKEN,
  NO_DATABASE,
  NOT_CONNECTED,
  PROJECT_CONNECTED,
} from "@devbox/machine/database.ts";
import { NO_PROJECT } from "@devbox/machine/project.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Effect } from "effect";

import {
  letsIn,
  machine,
  made,
  make,
  publish,
  refusal,
  remove,
  settled,
  update,
  updated,
} from "./support/databases.ts";
import { aSecond, daemon, push, WEB } from "./support/projects.ts";
import type { Hub, Server } from "./support/projects.ts";

const connect = (hub: Hub, fields: Fields = {}) =>
  hub.ask("database", {
    act: "connect",
    by: "octocat",
    database: "main",
    project: "web",
    ...fields,
  });

const disconnect = (hub: Hub, project = "web") =>
  hub.ask("database", {
    project,
    act: "disconnect",
    by: "octocat",
    database: "main",
  });

const envFileOf = ({ etc }: Server, project = "web") =>
  path.join(etc, "projects", `${project}.env`);

const envIn = (server: Server, project = "web") =>
  existsSync(envFileOf(server, project))
    ? readFileSync(envFileOf(server, project), "utf-8")
    : "";

const writeEnv = (server: Server, text: string) => {
  mkdirSync(path.dirname(envFileOf(server)), { recursive: true });
  writeFileSync(envFileOf(server), text);
};

const addressIn = (server: Server, project = "web", env = "DATABASE_URL") =>
  envIn(server, project)
    .split("\n")
    .find((line) => line.startsWith(`${env}=`))
    ?.slice(env.length + 1);

const reaches = (server: Server, project = "web", env = "DATABASE_URL") => {
  const address = addressIn(server, project, env);

  if (address === undefined) {
    return false;
  }

  const { hostname, password, pathname, username } = new URL(address);
  const { docker } = server;

  return (
    docker.networks.get(networkOf(project))?.has(hostname) === true &&
    docker.containers.get(hostname)?.running === true &&
    letsIn(docker.logins.get(hostname)?.get(username), password) &&
    pathname === `/${username}`
  );
};

const main = (hub: Hub) =>
  Effect.map(hub.databases, (databases) =>
    databases.find(({ name }) => name === "main")
  );

const both = (hub: Hub) =>
  Effect.gen(function* () {
    yield* hub.settle(WEB);
    yield* hub.settled();
    yield* made(hub);
  });

const connected = (hub: Hub) => Effect.andThen(both(hub), connect(hub));

const someTime = Effect.repeat(aSecond, { times: 80 });

const networksOf = ({ docker }: Server) =>
  [...docker.networks]
    .flatMap(([network, members]) =>
      members.has(serverOf("main")) ? [network] : []
    )
    .toSorted();

describe("a project a hub connects to a database", () => {
  test("gets an address it reaches the database at, for its next container", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const answer = yield* connected(hub);

        return {
          answer,
          now: yield* main(hub),
          web: yield* hub.project(),
        };
      })
    );

    expect([value.answer.status, value.answer.text]).toEqual([
      200,
      '{"database":"main"}',
    ]);
    expect(value.now?.projects).toEqual([
      { project: "web", env: "DATABASE_URL", connected: true },
    ]);
    expect(value.web.secrets).toEqual(["DATABASE_URL"]);
    expect(reaches(server)).toBe(true);
    expect(statSync(envFileOf(server)).mode % 0o1000).toBe(0o600);
  });

  test("has a password no command, answer, report or log holds", async () => {
    const server = machine();

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const answer = yield* connected(hub);

        return [answer, yield* main(hub), yield* hub.project()];
      })
    );

    const { password } = new URL(addressIn(server) ?? "");
    const log = readFileSync(actionLogFile(server.m.base), "utf-8");

    expect(password.length).toBeGreaterThan(40);

    const psqlRead = [...server.m.stdin.values()].join("\n");
    expect(psqlRead).toContain("password 'SCRAM-SHA-256$");

    for (const said of [
      JSON.stringify([server.m.calls, value]),
      psqlRead,
      log,
      err,
    ]) {
      expect(said).not.toContain(password);
    }

    expect(log).toContain("connected web to main");
  });

  test("keeps its other values, and has one of its own replaced only when that was asked", async () => {
    const server = machine();
    const OWN = "A=1\nDATABASE_URL=postgresql://elsewhere/web\nB=2\n";
    writeEnv(server, OWN);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const taken = yield* connected(hub);
        const left = [envIn(server), (yield* main(hub))?.projects];
        const other = yield* connect(hub, { env: "MAIN_URL" });
        yield* disconnect(hub);
        const replaced = yield* connect(hub, { replace: "yes" });

        return { left, other, replaced, taken };
      })
    );

    expect(refusal(value.taken)).toEqual([409, ENV_TAKEN]);
    expect(value.left).toEqual([OWN, []]);
    expect([value.other.status, value.replaced.status]).toEqual([200, 200]);
    expect(reaches(server)).toBe(true);
    expect(envIn(server).replaceAll(/URL=.*/gu, "URL=")).toBe(
      "A=1\nDATABASE_URL=\nB=2\n"
    );
  });

  test("shares the database's server with another, each with a login and an env file of its own", async () => {
    const server = machine();
    push(server.docker, "a", "well", "https://github.com/example/api");

    const API = {
      ...WEB,
      name: "postgres",
      domains: ["api.example.com"] as const,
      source: { ...WEB.source, url: "https://github.com/example/api" },
    } satisfies ProjectSpec;

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle(API);
        yield* hub.settled("postgres");
        yield* connected(hub);
        yield* connect(hub, { project: "postgres" });
      })
    );

    expect([reaches(server), reaches(server, "postgres")]).toEqual([
      true,
      true,
    ]);
    expect(addressIn(server)).not.toBe(addressIn(server, "postgres"));
    expect([
      ...(server.docker.logins.get(serverOf("main"))?.keys() ?? []),
    ]).toEqual([loginOf("web"), loginOf("postgres")]);
    expect(loginOf("postgres")).not.toBe("postgres");
  });

  test("still reaches it after an update, a container that went away, and a devboxd that starts again", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        publish(server, "b");
        yield* updated(hub);
        const afterUpdate = reaches(server);
        server.docker.containers.delete(serverOf("main"));

        for (const members of server.docker.networks.values()) {
          members.delete(serverOf("main"));
        }

        yield* someTime;

        return [afterUpdate, reaches(server)];
      })
    );

    expect(value).toEqual([true, true]);

    server.docker.networks.get(networkOf("web"))?.clear();
    await daemon(server, () => someTime);
    expect(reaches(server)).toBe(true);
  });

  test("is refused when there is no such project or database, it is connected, or the database is not up", async () => {
    const server = machine("never-ready");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const noDatabase = yield* connect(hub);
        yield* make(hub);
        yield* hub.settle(WEB);
        const settling = yield* connect(hub);
        publish(server, "a");
        yield* settled(hub);
        const noProject = yield* connect(hub, { project: "api" });
        const none = yield* disconnect(hub);
        yield* connect(hub);
        const address = addressIn(server);
        const again = yield* connect(hub, { env: "OTHER_URL" });
        const kept = addressIn(server) === address;
        yield* disconnect(hub);
        publish(server, "a", "exits");
        server.docker.containers.delete(serverOf("main"));
        yield* someTime;
        const down = yield* connect(hub);

        return {
          kept,
          refused: [noDatabase, settling, noProject, none, again, down],
        };
      })
    );

    expect(value.refused.map(refusal)).toEqual([
      [404, NO_DATABASE],
      [409, DATABASE_SETTLING],
      [404, NO_PROJECT],
      [404, NOT_CONNECTED],
      [409, ALREADY_CONNECTED],
      [409, DATABASE_DOWN],
    ]);
    expect(value.kept).toBe(true);
    expect(envIn(server)).toBe("");
  });

  test("is refused for a name devboxd would not write or a project it could not hold", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.forEach(
        [
          { env: "NOT A NAME" },
          { env: "A=1\nB" },
          { project: "web'; drop" },
          { replace: "maybe" },
        ],
        (fields) => connect(hub, fields)
      )
    );

    expect(value.map(refusal)).toEqual(
      value.map(() => [400, DATABASE_REFUSED])
    );
  });
});

describe("a project two databases are connected to", () => {
  test("has an address of each, and never one of them in place of the other", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        yield* make(hub, "18", "logs");
        yield* someTime;
        const first = addressIn(server);

        const held = yield* connect(hub, {
          database: "logs",
          replace: "yes",
        });

        const other = yield* connect(hub, {
          database: "logs",
          env: "LOGS_URL",
        });

        return { held, other, isKept: addressIn(server) === first };
      })
    );

    expect(refusal(value.held)).toEqual([409, ENV_CONNECTED]);
    expect(value.other.status).toBe(200);
    expect(value.isKept).toBe(true);
    expect([reaches(server), reaches(server, "web", "LOGS_URL")]).toEqual([
      true,
      true,
    ]);
  });
});

describe("a connection that was cut off", () => {
  test("is shown as not connected, and the same ask goes on with it", async () => {
    const server = machine();

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* both(hub);
        server.docker.sqlFails = true;
        const failed = yield* connect(hub, { env: "FIRST_URL" });
        const between = (yield* main(hub))?.projects;
        yield* someTime;
        const joined = networksOf(server);
        server.docker.sqlFails = false;
        const finished = yield* connect(hub);

        return { between, failed, finished, joined };
      })
    );

    expect(refusal(value.failed)).toEqual([502, CONNECT_UNFINISHED]);
    expect(value.between).toEqual([
      { project: "web", env: "FIRST_URL", connected: false },
    ]);
    expect(value.joined).toEqual([DATABASES_NETWORK]);
    expect(value.finished.status).toBe(200);
    expect(reaches(server)).toBe(true);
    expect(err).toContain("could not write to the log");
  });

  test("leaves no address under the name it was first asked for, also when it is cut off again", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* both(hub);
        server.docker.sqlFails = true;
        yield* connect(hub, { env: "FIRST_URL" });
        writeEnv(
          server,
          `FIRST_URL=postgresql://${loginOf("web")}:old@${serverOf("main")}:5432/${loginOf("web")}\n`
        );
        yield* connect(hub, { env: "SECOND_URL" });
        const between = envIn(server);
        server.docker.sqlFails = false;
        yield* disconnect(hub);

        return between;
      })
    );

    expect([value, envIn(server)]).toEqual(["", ""]);
  });

  test("can be taken back instead, which leaves nothing of it", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* both(hub);
        server.docker.sqlFails = true;
        yield* connect(hub);
        server.docker.sqlFails = false;
        const undone = yield* disconnect(hub);

        return [undone.status, (yield* main(hub))?.projects];
      })
    );

    expect(value).toEqual([200, []]);
    expect(envIn(server)).toBe("");
    expect(networksOf(server)).toEqual([DATABASES_NETWORK]);
  });
});

describe("a project a hub disconnects from a database", () => {
  test("no longer reaches it, and finds its own login again when it comes back", async () => {
    const server = machine();
    writeEnv(server, "A=1\n");

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        const before = addressIn(server);
        const gone = yield* disconnect(hub);
        const env = envIn(server);
        const networks = networksOf(server);

        const login = server.docker.logins
          .get(serverOf("main"))
          ?.get(loginOf("web"));

        const projects = (yield* main(hub))?.projects;
        yield* connect(hub);

        return { before, env, gone, login, networks, projects };
      })
    );

    expect(value.gone.status).toBe(200);
    expect(value).toMatchObject({
      env: "A=1\n",
      login: null,
      networks: [DATABASES_NETWORK],
      projects: [],
    });
    expect(reaches(server)).toBe(true);
    expect(addressIn(server)).not.toBe(value.before);
  });

  test("keeps a value someone wrote over the address", async () => {
    const server = machine();

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        writeEnv(server, "DATABASE_URL=postgresql://elsewhere/web\n");
        yield* disconnect(hub);
      })
    );

    expect(envIn(server)).toBe("DATABASE_URL=postgresql://elsewhere/web\n");
    expect(networksOf(server)).toEqual([DATABASES_NETWORK]);
  });

  test("is let go also while docker starts the database over and over, and the next container is not on its network", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        const crashing = server.docker.containers.get(serverOf("main"));
        Object.assign(crashing ?? {}, { running: false, restarting: true });
        const gone = yield* disconnect(hub);
        yield* someTime;

        return { gone, crashing };
      })
    );

    const next = server.docker.containers.get(serverOf("main"));

    expect(value.gone.status).toBe(200);
    expect(next?.running).toBe(true);
    expect(next).not.toBe(value.crashing);
    expect(networksOf(server)).toEqual([DATABASES_NETWORK]);
  });

  test("is said to be half done when its env file cannot be written, and the same ask finishes it", async () => {
    const server = machine();

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        const written = envIn(server);
        const file = envFileOf(server);
        renameSync(file, `${file}.away`);
        mkdirSync(file);
        const half = yield* disconnect(hub);
        const between = (yield* main(hub))?.projects;
        rmdirSync(file);
        writeEnv(server, written);
        const whole = yield* disconnect(hub);

        return { between, half, whole };
      })
    );

    expect(refusal(value.half)).toEqual([502, CONNECT_UNFINISHED]);
    expect(value.between).toEqual([
      { project: "web", env: "DATABASE_URL", connected: false },
    ]);
    expect(value.whole.status).toBe(200);
    expect(envIn(server)).toBe("");
    expect(err).toContain("could not write the project's env file");
  });

  test("is let go also while the database does not run, so both can be removed", async () => {
    const server = machine();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* connected(hub);
        const held = [yield* hub.ask("remove-project", { project: "web" })];
        held.push(yield* remove(hub));
        publish(server, "a", "exits");
        server.docker.containers.delete(serverOf("main"));
        yield* someTime;
        const gone = yield* disconnect(hub);
        const project = yield* hub.ask("remove-project", { project: "web" });
        const database = yield* remove(hub);

        return { held, after: [gone, project, database] };
      })
    );

    expect(value.held.map(refusal)).toEqual([
      [409, PROJECT_CONNECTED],
      [409, DATABASE_CONNECTED],
    ]);
    expect(value.after.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(envIn(server)).toBe("");
  });
});

describe("a database written down before devboxd connected any", () => {
  test("is taken up with no projects, and connects one", async () => {
    const server = machine();
    await daemon(server, both);
    const file = path.join(server.state, "databases/main.json");

    const written = readFileSync(file, "utf-8");
    const before = written.replace('"projects":[],', "");
    writeFileSync(file, before);
    expect(before).not.toBe(written);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settled(hub);
        const projects = (yield* main(hub))?.projects;
        const { status } = yield* connect(hub);
        yield* update(hub);

        return { projects, status };
      })
    );

    expect(value).toEqual({ projects: [], status: 200 });
    expect(reaches(server)).toBe(true);
  });
});
