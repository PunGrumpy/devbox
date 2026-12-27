import { describe, expect, test } from "bun:test";

import { Effect, Option, Result, Schema } from "effect";

import { gateOf, githubSignInOf, SIGN_IN_PATH } from "../src/hub/github.ts";
import type { Caller } from "../src/hub/login.ts";
import { peopleIn } from "../src/hub/people.ts";
import type { People } from "../src/hub/people.ts";
import type { Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { SIGNED_IN } from "./support/callers.ts";
import { machineOver, PROJECT, saying, workerOver } from "./support/devboxd.ts";
import {
  CLIENT_ID,
  CLIENT_SECRET,
  githubSettings,
  OWNER_ID,
  STRANGER_ID,
  walkSignIn,
} from "./support/github.ts";
import { received } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { memorySql } from "./support/record.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const ROLES = ["viewer", "member", "owner"] as const satisfies readonly Role[];
const ORIGIN = "https://hub.example.com";
const PEOPLE = "/api/people";
const FRIEND = { id: "7", login: "made-up-friend" };

const SIGN_IN = Result.getSuccess(githubSignInOf(githubSettings(ORIGIN)));

const OWNER = { id: String(OWNER_ID), login: null, role: "owner" } as const;

const NAMED = new Set([OWNER.id]);

const keptIn = (sql: Sql, named: ReadonlySet<string> = NAMED) =>
  peopleIn(sql, SIGN_IN, named);

const API = Option.getOrThrow(SIGN_IN).hosts.api;

const APP = btoa(`${CLIENT_ID}:${CLIENT_SECRET}`);

const as = (role: Role) => ({ ...SIGNED_IN, role }) satisfies Caller;

const RELEASE = { project: "web" };

const DUMP = { act: "dump", database: "main" };

const RESTORE = {
  act: "restore",
  database: "again",
  from: "main",
  engine: "postgresql",
  version: "18",
};

const CHOICES = { agents: [], apps: [], tools: [] };

const NEW_MACHINE = {
  ...CHOICES,
  name: "edge-9",
  user: "dev",
  host: "edge-9",
  port: 22,
  jump: null,
};

const SEALED = {
  project: "web",
  name: "TOKEN",
  sealed: `B${"s".repeat(159)}`,
};

const MEMBERS_MAY = [
  ["GET", "journal?unit=ssh.service&lines=5", null],
  ["GET", "log?run=20261130T120030000Z-a1b2c3&from=0", null],
  ["GET", "board", null],
  ["GET", "project-log?project=web&log=app&lines=5", null],
  ["POST", "restart-unit", { unit: "ssh.service" }],
  ["POST", "deploy", RELEASE],
  ["POST", "deploy", { ...RELEASE, release: "2" }],
  ["POST", "backup-project", RELEASE],
  ["POST", "backup-database", DUMP],
] as const;

const ONLY_OWNERS_MAY = [
  ["GET", "journal?unit=devbox.service&lines=5", null],
  ["GET", "journal?unit=t3code.service&lines=5", null],
  ["GET", "journal?unit=user@1000.service&lines=5", null],
  ["POST", "backup-database", RESTORE],
  ["POST", "update", null],
  ["POST", "pair", null],
  ["POST", "apply", CHOICES],
  ["POST", "install", NEW_MACHINE],
  ["POST", "leave", null],
  ["POST", "reboot", null],
  ["POST", "updates", null],
  ["POST", "project", PROJECT.spec],
  ["DELETE", "project?project=web", null],
  ["POST", "project-secret", SEALED],
  ["DELETE", "database?database=main", null],
  [
    "POST",
    "database",
    { act: "connect", database: "main", project: "web", env: "DATABASE_URL" },
  ],
] as const;

const Row = Schema.Struct({
  action: Schema.String,
  about: Schema.Record(Schema.String, Schema.String),
  outcome: Schema.String,
});

const Rows = Schema.Struct({ rows: Schema.Array(Row) });

const Listed = Schema.Struct({
  people: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      login: Schema.NullOr(Schema.String),
      role: Schema.String,
    })
  ),
});

const Way = Schema.Struct({ user: Schema.Struct({ role: Schema.String }) });

const account = (status: number, body: Schema.Json) =>
  Effect.succeed(Option.some({ status, body: JSON.stringify(body) }));

const github = (answer: ReturnType<typeof account>) => {
  const heard: { url: string; authorization: string | undefined }[] = [];

  return {
    heard,
    request: ((url, { headers }) => {
      heard.push({ url, authorization: headers?.authorization });

      return answer;
    }) satisfies NonNullable<
      NonNullable<Parameters<typeof workerOver>[0]>["request"]
    >,
  };
};

const IS_FRIEND = account(200, { ...FRIEND, id: 7, type: "User" });

describe.each(HUBS)("who may do what, on %s", (_hub, over) => {
  const playing = (answer = IS_FRIEND, sql: Sql = memorySql()) => {
    const people = keptIn(sql);
    const { heard, request } = github(answer);
    const hub = over({ people, request, says: saying(500, {}) });

    const send = async (
      role: Role,
      method: string,
      url: string,
      body: Schema.Json = null
    ) =>
      await hub.ask(method, url, {
        caller: as(role),
        body: body === null ? "" : JSON.stringify(body),
      });

    const status = async (...asking: Parameters<typeof send>) => {
      const reply = await send(...asking);

      return reply.status;
    };

    const read = async <T, E>(schema: Schema.Codec<T, E>, url: string) => {
      const reply = await send("viewer", "GET", url);

      return readJson(schema, String(reply.body));
    };

    return { asked: hub.asked, heard, people, read, send, status };
  };

  const answersTo = async (method: string, what: string, body: Schema.Json) =>
    await Promise.all(
      ROLES.map(async (role) => {
        const { asked, status } = playing();
        const url = `/api/machines/edge-7/${what}`;
        const answered = await status(role, method, url, body);

        return { asked: asked.length, isRefused: answered === 403 };
      })
    );

  const may = { asked: 1, isRefused: false };
  const mayNot = { asked: 0, isRefused: true };

  test.each(MEMBERS_MAY)(
    "a member and an owner may %s %s, and a viewer may not",
    async (method, what, body) => {
      expect(await answersTo(method, what, body)).toEqual([mayNot, may, may]);
    }
  );

  test.each(ONLY_OWNERS_MAY)(
    "only an owner may %s %s",
    async (method, what, body) => {
      expect(await answersTo(method, what, body)).toEqual([
        mayNot,
        mayNot,
        may,
      ]);
    }
  );

  test.each([
    ["DELETE", "/api/cloudflare", null],
    ["DELETE", "/api/cloudflare/tunnels/edge-7", null],
    ["POST", PEOPLE, { login: FRIEND.login, role: "owner" }],
    ["PUT", `${PEOPLE}/7`, { role: "owner" }],
    ["DELETE", `${PEOPLE}/7`, null],
  ] as const)("only an owner may %s %s", async (method, url, body) => {
    const { heard, people, status } = playing();
    people.add({ ...FRIEND, role: "viewer" }, 0);

    expect(await status("viewer", method, url, body)).toBe(403);
    expect(await status("member", method, url, body)).toBe(403);
    expect(heard).toEqual([]);
    expect(people.all().filter(({ id }) => id !== OWNER.id)).toEqual([
      { ...FRIEND, role: "viewer" },
    ]);
  });

  test("a viewer sees the machines, the record, the people and their own role", async () => {
    const { read, status } = playing();

    const seen = await Promise.all(
      ["/api/machines", "/api/record", PEOPLE].map(
        async (url) => await status("viewer", "GET", url)
      )
    );

    expect(seen).toEqual([200, 200, 200]);
    expect(await read(Way, "/api/login")).toEqual({ user: { role: "viewer" } });
  });

  test("the record holds a refused change, and not a refused read", async () => {
    const { read, status } = playing();
    await status("viewer", "POST", "/api/machines/edge-7/reboot");
    await status("viewer", "GET", "/api/machines/edge-7/board");

    expect(await read(Rows, "/api/record")).toEqual({
      rows: [{ action: "reboot", about: {}, outcome: "refused" }],
    });
  });

  test("an owner adds a person by login, changes their role and takes them out", async () => {
    const { heard, people, read, status } = playing();
    const sent = { login: "Made-Up-Friend", role: "member" };

    expect(await status("owner", "POST", PEOPLE, sent)).toBe(201);
    expect(heard).toEqual([
      { url: `${API}/users/Made-Up-Friend`, authorization: `Basic ${APP}` },
    ]);
    expect(await read(Listed, PEOPLE)).toEqual({
      people: [
        { id: OWNER.id, login: OWNER.login, role: OWNER.role },
        { ...FRIEND, role: "member" },
      ],
    });

    expect(await status("owner", "POST", PEOPLE, sent)).toBe(409);
    expect(
      await status("owner", "PUT", `${PEOPLE}/7`, { role: "viewer" })
    ).toBe(200);
    expect(people.roleOf("7")).toEqual(Option.some("viewer"));

    expect(await status("owner", "DELETE", `${PEOPLE}/7`)).toBe(200);
    expect(people.roleOf("7")).toEqual(Option.none());
    expect(await status("owner", "DELETE", `${PEOPLE}/7`)).toBe(404);

    expect(await read(Rows, "/api/record")).toEqual({
      rows: [
        { action: "remove-person", about: { person: "7" }, outcome: "failed" },
        {
          action: "remove-person",
          about: { person: FRIEND.login },
          outcome: "done",
        },
        {
          action: "change-role",
          about: { person: FRIEND.login, role: "viewer" },
          outcome: "done",
        },
        {
          action: "add-person",
          about: { person: "Made-Up-Friend", role: "member" },
          outcome: "failed",
        },
        {
          action: "add-person",
          about: { person: "Made-Up-Friend", role: "member" },
          outcome: "done",
        },
      ],
    });
  });

  test("an owner taken out while GitHub answers adds nobody", async () => {
    const people = keptIn(memorySql());
    people.add({ ...FRIEND, role: "owner" }, 0);

    const hub = over({
      people,
      request: () =>
        Effect.suspend(() => {
          people.remove(FRIEND.id);

          return account(200, { id: 8, login: "another", type: "User" });
        }),
    });

    const reply = await hub.ask("POST", PEOPLE, {
      caller: { ...as("owner"), user: { ...SIGNED_IN.user, ...FRIEND } },
      body: JSON.stringify({ login: "another", role: "owner" }),
    });

    expect(reply.status).toBe(403);
    expect(people.all().filter(({ id }) => id !== OWNER.id)).toEqual([]);
  });

  test("nobody lowers or removes the last owner, and any other owner may go", async () => {
    const { people, send, status } = playing();
    const url = `${PEOPLE}/${OWNER.id}`;
    people.add({ ...FRIEND, role: "member" }, 0);

    const refused = await send("owner", "PUT", url, { role: "member" });

    expect(refused.status).toBe(409);
    expect(String(refused.body)).toContain("only owner");
    expect(await status("owner", "DELETE", url)).toBe(409);
    expect(await status("owner", "PUT", url, { role: "owner" })).toBe(200);
    expect(people.find(OWNER.id)).toEqual(Option.some(OWNER));

    people.change(FRIEND.id, "owner");
    expect(await status("owner", "DELETE", url)).toBe(200);
    expect(people.all()).toEqual([{ ...FRIEND, role: "owner" }]);
  });

  test.each([
    ["lower", "PUT", { role: "viewer" }],
    ["remove", "DELETE", null],
  ] as const)(
    "two owners who %s each other at once leave one",
    async (_what, method, body) => {
      const { people, status } = playing();
      people.add({ ...FRIEND, role: "owner" }, 0);

      const statuses = await Promise.all(
        [OWNER.id, FRIEND.id].map(
          async (id) => await status("owner", method, `${PEOPLE}/${id}`, body)
        )
      );

      expect(new Set(statuses)).toEqual(new Set([200, 409]));
      expect(people.all().filter(({ role }) => role === "owner")).toHaveLength(
        1
      );
    }
  );

  test("asks GitHub once for the login of an owner it knows by id alone", async () => {
    const { heard, people, read } = playing(
      account(200, { id: OWNER_ID, login: "made-up-owner", type: "User" })
    );

    const known = { people: [{ ...OWNER, login: "made-up-owner" }] };

    expect(await read(Listed, PEOPLE)).toEqual(known);
    expect(await read(Listed, PEOPLE)).toEqual(known);
    expect(heard.map(({ url }) => url)).toEqual([`${API}/user/${OWNER.id}`]);
    expect(people.roleOf(OWNER.id)).toEqual(Option.some("owner"));
  });

  test.each([
    ["another account", account(200, { ...FRIEND, id: 7, type: "User" })],
    ["a page that is no answer", account(200, "<!doctype html>")],
    ["no such account", account(404, { message: "Not Found" })],
    ["nothing", Effect.succeed(Option.none())],
    ["nothing in time", Effect.never],
  ])("shows an owner by id when GitHub says %s", async (_said, answer) => {
    const { read } = playing(answer);

    expect(await read(Listed, PEOPLE)).toEqual({ people: [OWNER] });
  });

  test.each([
    ["no such account", account(404, { message: "Not Found" }), 404],
    [
      "an organization",
      account(200, { id: 7, login: "made-up-org", type: "Organization" }),
      400,
    ],
    ["a page that is no answer", account(200, "<!doctype html>"), 503],
    ["its limit reached", account(403, { message: "rate limit" }), 503],
    ["nothing", Effect.succeed(Option.none()), 503],
  ])("adds nobody when GitHub says %s", async (_said, answer, status) => {
    const { people, send } = playing(answer);
    const sent = { login: FRIEND.login, role: "viewer" };
    const reply = await send("owner", "POST", PEOPLE, sent);

    expect(reply.status).toBe(status);
    expect(String(reply.body)).not.toContain(CLIENT_SECRET);
    expect(people.all().filter(({ id }) => id !== OWNER.id)).toEqual([]);
  });

  test("takes only a login GitHub could give, a role there is, and nothing else", async () => {
    const { heard, status } = playing();

    const bad: readonly Schema.Json[] = [
      { login: "../user", role: "viewer" },
      { login: "", role: "viewer" },
      { login: FRIEND.login, role: "admin" },
      { login: FRIEND.login },
      { login: FRIEND.login, role: "viewer", id: "4242" },
    ];

    const refused = await Promise.all(
      bad.map(async (sent) => await status("owner", "POST", PEOPLE, sent))
    );

    expect(refused).toEqual(bad.map(() => 400));
    expect(heard).toEqual([]);
    expect(await status("owner", "PUT", `${PEOPLE}/7`, {})).toBe(400);
    expect(await status("owner", "DELETE", `${PEOPLE}/x`)).toBe(404);
    expect(await status("owner", "PUT", PEOPLE)).toBe(405);
    expect(await status("owner", "GET", `${PEOPLE}/7`)).toBe(405);
  });

  test("says so when it cannot read or save the people, and adds nobody", async () => {
    const { status } = playing(IS_FRIEND, () => {
      throw new Error("database or disk is full");
    });

    const sent = { login: FRIEND.login, role: "viewer" };
    expect(await status("viewer", "GET", PEOPLE)).toBe(503);
    expect(await status("owner", "POST", PEOPLE, sent)).toBe(503);
  });
});

describe("what only one of the hubs is asked", () => {
  const VIEWING = { caller: as("viewer") };

  test("only an owner makes a machine's code or forgets a machine", async () => {
    const kv = memoryKv();
    const { ask } = workerOver({ kv });
    const before = kv.list("");

    const made = await ask("POST", "/api/enroll", {
      caller: as("member"),
      body: '{"name":"edge-9"}',
    });

    const forgot = await ask("DELETE", "/api/machines/edge-7", VIEWING);

    expect([made.status, forgot.status]).toEqual([403, 403]);
    expect(kv.list("")).toEqual(before);
  });

  test("only an owner connects Cloudflare", async () => {
    const { ask } = machineOver();
    const body = JSON.stringify({ token: `made-up-${"t".repeat(32)}` });
    const reply = await ask("PUT", "/api/cloudflare", { ...VIEWING, body });

    expect(reply.status).toBe(403);
  });
});

const signedInAs = async (id: number, people: People) => {
  const gate = gateOf(SIGN_IN, people);

  const { cookie } = await walkSignIn(
    async (method, url, headers, body) => {
      const answer = await gate(received(method, url, headers, body));

      if (!(answer instanceof Response)) {
        throw new TypeError(`the hub routed ${method} ${url}`);
      }

      return answer;
    },
    ORIGIN,
    id
  );

  return async () => {
    const answer = await gate(received("GET", "/api/login", { cookie }));

    return answer instanceof Response ? null : answer.caller;
  };
};

describe("who may sign in", () => {
  test("somebody added may, and a change to their role counts at their next request", async () => {
    const people = keptIn(memorySql());
    const id = String(STRANGER_ID);
    people.add({ id, login: "user-9999", role: "member" }, 0);

    const caller = await signedInAs(STRANGER_ID, people);
    expect(await caller()).toMatchObject({ role: "member", user: { id } });

    people.change(id, "viewer");
    expect(await caller()).toMatchObject({ role: "viewer" });

    people.remove(id);
    expect(await caller()).toMatchObject({ kind: "guest", user: { id } });
  });

  test("nobody, when the people cannot be read, until they can be", async () => {
    const sql = memorySql();
    let isBroken = false;

    const people = keptIn((...asked) => {
      if (isBroken) {
        throw new Error("unable to open database file");
      }

      return sql(...asked);
    });

    const caller = await signedInAs(OWNER_ID, people);
    isBroken = true;
    expect(await caller()).toEqual({ kind: "signed-out" });

    isBroken = false;
    expect(await caller()).toMatchObject({ role: "owner" });
  });

  test("nobody, while the hub has no owner", async () => {
    const people = keptIn(memorySql(), new Set());
    people.add({ ...FRIEND, role: "member" }, 0);
    const gate = gateOf(SIGN_IN, people);

    expect(await gate(received("GET", "/api/login", {}))).toMatchObject({
      caller: { kind: "not-set-up" },
    });
    expect(await gate(received("POST", SIGN_IN_PATH, {}))).toMatchObject({
      status: 503,
    });
  });
});

describe("the owners the settings name", () => {
  const id = String(STRANGER_ID);
  const BOTH = new Set([OWNER.id, id]);

  test("are brought in once each, so one removed or lowered on the page stays so", () => {
    const sql = memorySql();
    const first = keptIn(sql, new Set([...BOTH, FRIEND.id]));
    first.remove(id);
    first.change(FRIEND.id, "viewer");

    const again = keptIn(sql, new Set([...BOTH, FRIEND.id]));

    expect(again.roleOf(OWNER.id)).toEqual(Option.some("owner"));
    expect(again.roleOf(id)).toEqual(Option.none());
    expect(again.roleOf(FRIEND.id)).toEqual(Option.some("viewer"));
  });

  test("stay when the settings no longer name them", () => {
    const sql = memorySql();
    keptIn(sql, BOTH);

    expect(
      keptIn(sql, new Set())
        .all()
        .map(({ role }) => role)
    ).toEqual(["owner", "owner"]);
  });

  test("keep their login when an owner had added them before", () => {
    const sql = memorySql();
    keptIn(sql).add({ id, login: "user-9999", role: "member" }, 0);

    expect(keptIn(sql, BOTH).find(id)).toEqual(
      Option.some({ id, login: "user-9999", role: "owner" })
    );
  });

  test("are brought in again to a hub whose people hold no owner", () => {
    const sql = memorySql();
    keptIn(sql);
    sql("DELETE FROM people");

    expect(keptIn(sql).all()).toEqual([OWNER]);
  });

  test("come in once the hub can save them, when it could not at its start", () => {
    const sql = memorySql();
    let isFull = true;

    const people = keptIn((statement, ...values) => {
      if (isFull && statement.startsWith("INSERT")) {
        throw new Error("database or disk is full");
      }

      return sql(statement, ...values);
    });

    expect(people.isOwned()).toEqual(Option.none());

    isFull = false;
    expect(people.roleOf(OWNER.id)).toEqual(Option.some("owner"));
  });
});

test("a kept person is nobody on another GitHub, where the same id is another account", () => {
  const sql = memorySql();
  const id = String(STRANGER_ID);
  keptIn(sql).add({ id, login: "user-9999", role: "owner" }, 0);

  const elsewhere = peopleIn(
    sql,
    Result.getSuccess(
      githubSignInOf({
        ...githubSettings(ORIGIN),
        HUB_GITHUB_URL: "https://github.example.com",
        HUB_GITHUB_API_URL: "https://github.example.com/api/v3",
      })
    ),
    new Set()
  );

  expect(elsewhere.roleOf(id)).toEqual(Option.none());
  expect(elsewhere.all()).toEqual([]);
  expect(elsewhere.isOwned()).toEqual(Option.some(false));
});
