import { describe, expect, test } from "bun:test";

import { Effect, Option, Result, Schema } from "effect";

import { gateOf, githubSignInOf } from "../src/hub/github.ts";
import type { Caller } from "../src/hub/login.ts";
import { peopleIn } from "../src/hub/people.ts";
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

const settingsWith = (extra: Record<string, string>) =>
  Result.getSuccess(githubSignInOf({ ...githubSettings(ORIGIN), ...extra }));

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
      isFixed: Schema.Boolean,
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
    const people = peopleIn(sql, SIGN_IN);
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
    expect(people.added()).toEqual([{ ...FRIEND, role: "viewer" }]);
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
      {
        url: `${Option.getOrThrow(SIGN_IN).hosts.api}/users/Made-Up-Friend`,
        authorization: `Basic ${APP}`,
      },
    ]);
    expect(await read(Listed, PEOPLE)).toEqual({
      people: [
        { id: String(OWNER_ID), login: null, role: "owner", isFixed: true },
        { ...FRIEND, role: "member", isFixed: false },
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
    const people = peopleIn(memorySql(), SIGN_IN);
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
    expect(people.added()).toEqual([]);
  });

  test("nobody lowers, removes or adds again an owner the settings name", async () => {
    const { people, status } = playing(
      account(200, { id: OWNER_ID, login: "user-4242", type: "User" })
    );

    const url = `${PEOPLE}/${OWNER_ID}`;
    const sent = { login: "user-4242", role: "viewer" };

    expect(await status("owner", "PUT", url, { role: "viewer" })).toBe(409);
    expect(await status("owner", "DELETE", url)).toBe(409);
    expect(await status("owner", "POST", PEOPLE, sent)).toBe(409);
    expect(people.roleOf(String(OWNER_ID))).toEqual(Option.some("owner"));
    expect(people.added()).toEqual([]);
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
    expect(people.added()).toEqual([]);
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

const signedInAs = async (id: number, people: ReturnType<typeof peopleIn>) => {
  const gate = gateOf(SIGN_IN, people.roleOf);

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
    const people = peopleIn(memorySql(), SIGN_IN);
    const id = String(STRANGER_ID);
    people.add({ id, login: "user-9999", role: "member" }, 0);

    const caller = await signedInAs(STRANGER_ID, people);
    expect(await caller()).toMatchObject({ role: "member", user: { id } });

    people.change(id, "viewer");
    expect(await caller()).toMatchObject({ role: "viewer" });

    people.remove(id);
    expect(await caller()).toEqual({ kind: "signed-out" });
  });

  test("the accounts the settings name still may when the people cannot be read, and nobody else", () => {
    const people = peopleIn(() => {
      throw new Error("unable to open database file");
    }, SIGN_IN);

    expect(people.roleOf(String(OWNER_ID))).toEqual(Option.some("owner"));
    expect(people.roleOf("7")).toEqual(Option.none());
  });
});

describe("who a kept person is", () => {
  const id = String(STRANGER_ID);

  test("nobody on another GitHub, where the same id is another account", () => {
    const sql = memorySql();
    peopleIn(sql, SIGN_IN).add({ id, login: "user-9999", role: "owner" }, 0);

    const elsewhere = peopleIn(
      sql,
      settingsWith({
        HUB_GITHUB_URL: "https://github.example.com",
        HUB_GITHUB_API_URL: "https://github.example.com/api/v3",
      })
    );

    expect(elsewhere.roleOf(id)).toEqual(Option.none());
    expect(elsewhere.added()).toEqual([]);
  });

  test("out of the hub once the settings named them and then no longer do", () => {
    const sql = memorySql();
    peopleIn(sql, SIGN_IN).add({ id, login: "user-9999", role: "member" }, 0);

    const named = peopleIn(sql, settingsWith({ HUB_GITHUB_USERS: id }));
    expect(named.roleOf(id)).toEqual(Option.some("owner"));

    expect(peopleIn(sql, SIGN_IN).roleOf(id)).toEqual(Option.none());
  });
});
