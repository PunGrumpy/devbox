import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Option, Result, Schema } from "effect";
import { constVoid } from "effect/Function";

import { databaseFile, databaseIn } from "../src/hub/database-file.ts";
import { githubSignInOf, SIGN_IN_PATH } from "../src/hub/github.ts";
import type { Caller } from "../src/hub/login.ts";
import { peopleIn } from "../src/hub/people.ts";
import { recordIn } from "../src/hub/record.ts";
import type { HubDatabase, Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { guestOf, SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import { durableObject, ORIGIN } from "./support/durable-object.ts";
import {
  fakeGitHub,
  githubSettings,
  OWNER_ID,
  Started,
  walkSignIn,
} from "./support/github.ts";
import { readJson } from "./support/json.ts";
import { databaseOver, memorySql } from "./support/record.ts";
import { signingIn } from "./support/signing-in.ts";
import "./support/tmp.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const ACCESS = "/api/access";
const ALLOWED = "/api/access/allowed";
const ASK = "/api/access/ask";
const REQUESTS = "/api/access/requests";
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-28T12:00:00.000Z");

const OWNER = String(OWNER_ID);

const ADA = 7;
const BOB = 8;
const EVE = 9;

interface Address {
  readonly email: string;
  readonly verified: boolean;
}

const verified = (email: string) =>
  ({ email, verified: true }) satisfies Address;

const LOGINS = new Map([
  [OWNER_ID, `user-${OWNER_ID}`],
  [ADA, "ada"],
  [BOB, "bob"],
  [EVE, "eve"],
]);

const addresses = new Map<number, readonly Address[] | null>();

const GITHUB = fakeGitHub((id) => ({
  login: LOGINS.get(id) ?? `user-${id}`,
  email: `${LOGINS.get(id) ?? id}@home.example`,
  emails: addresses.get(id),
})).url.origin;

const signInAt = (github: string) =>
  Result.getSuccess(githubSignInOf(githubSettings(ORIGIN, [OWNER_ID], github)));

const SIGN_IN = signInAt(GITHUB);

const peopleOf = (database: HubDatabase) =>
  peopleIn(database, SIGN_IN, new Set([OWNER]));

const guest = (id: number, request: "closed" | "open" = "open") =>
  guestOf({ id: String(id), login: LOGINS.get(id) ?? "" }, request);

const ownerCalled = (id: number) =>
  ({
    ...guest(id),
    kind: "signed-in",
    role: "owner",
  }) as const satisfies Caller;

const Row = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  for: Schema.String,
  role: Schema.String,
  people: Schema.Number,
});

const Shown = Schema.Struct({
  door: Schema.String,
  allowed: Schema.Array(Row),
  requests: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      login: Schema.String,
      note: Schema.String,
      askedAt: Schema.String,
      expiresAt: Schema.String,
    })
  ),
});

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      by: Schema.Struct({ login: Schema.String }),
      action: Schema.String,
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

const lookedUp = (url: string) => {
  const login = new URL(url).pathname.split("/").at(-1)?.toLowerCase();
  const found = [...LOGINS].find(([, named]) => named === login);

  return Effect.succeed(
    Option.some(
      found === undefined
        ? { status: 404, body: "{}" }
        : {
            status: 200,
            body: JSON.stringify({
              id: found[0],
              login: found[1],
              type: "User",
            }),
          }
    )
  );
};

afterEach(() => {
  setSystemTime();
  addresses.clear();
});

type Over = (typeof HUBS)[number][1];

const playingOn =
  (over: Over) =>
  (
    database: HubDatabase = databaseOver(memorySql()),
    during: () => void = constVoid
  ) => {
    const people = peopleOf(database);

    const { ask } = over({
      people,
      record: recordIn(database),
      request: (url) =>
        Effect.suspend(() => {
          during();

          return lookedUp(url);
        }),
    });

    const send = async (
      caller: Caller,
      method: string,
      url: string,
      body: Schema.Json = null
    ) =>
      await ask(method, url, {
        caller,
        body: body === null ? "" : JSON.stringify(body),
      });

    const status = async (...asking: Parameters<typeof send>) => {
      const reply = await send(...asking);

      return reply.status;
    };

    const shown = async () => {
      const reply = await send(SIGNED_IN, "GET", ACCESS);

      return readJson(Shown, String(reply.body));
    };

    return {
      people,
      send,
      shown,
      status,
      sql: database.sql,
      ...signingIn(people, SIGN_IN),
      allow: async (named: string, role?: Role) => {
        const reply = await send(
          SIGNED_IN,
          "POST",
          ALLOWED,
          role === undefined ? { for: named } : { role, for: named }
        );

        expect(reply.status).toBe(201);

        return readJson(Row, String(reply.body));
      },
      open: async (door = "requests") => {
        expect(await status(SIGNED_IN, "PUT", ACCESS, { door })).toBe(200);
      },
      join: async (id: number, note = "") =>
        await status(guest(id), "POST", ASK, { note }),
      rows: async () => {
        const reply = await send(SIGNED_IN, "GET", "/api/record");

        return readJson(Rows, String(reply.body)).rows.map(
          ({ about, action, by, outcome }) => [by.login, action, about, outcome]
        );
      },
    };
  };

const roleOf = (
  { people }: Pick<ReturnType<ReturnType<typeof playingOn>>, "people">,
  id: number
) => Option.getOrNull(people.roleOf(String(id)));

const BOSS = `user-${OWNER_ID}`;

const COMES_IN = [true, "member"] as const;
const STAYS_OUT = [false, null] as const;

describe.each(HUBS)("the allow list on %s", (_hub, over) => {
  const playing = playingOn(over);

  test("holds an account, an email and a domain, each a viewer unless it says more", async () => {
    const { allow, shown, people } = playing();

    const made = [
      await allow("Ada"),
      await allow("Friend@Example.com", "member"),
      await allow("@Team.Example"),
      await allow("b.example"),
    ];

    expect(made).toEqual([
      { id: "1", kind: "account", for: "ada", role: "viewer", people: 1 },
      {
        id: "2",
        kind: "email",
        for: "Friend@Example.com",
        role: "member",
        people: 0,
      },
      {
        id: "3",
        kind: "domain",
        for: "team.example",
        role: "viewer",
        people: 0,
      },
      { id: "4", kind: "domain", for: "b.example", role: "viewer", people: 0 },
    ]);
    expect(await shown()).toEqual({
      door: "invited",
      allowed: made,
      requests: [],
    });
    expect(people.find(String(ADA))).toEqual(
      Option.some({ id: "7", login: "ada", role: "viewer" })
    );
  });

  test("an account may be an owner by its row, which shows the role it has now", async () => {
    const { allow, people, shown } = playing();
    await allow("ada", "owner");
    people.change(String(ADA), "member");

    expect(await shown()).toMatchObject({
      allowed: [{ for: "ada", role: "member" }],
    });
  });

  test("refuses an owner by email or domain, and whatever names nobody", async () => {
    const { shown, status } = playing();

    const bad: readonly Schema.Json[] = [
      { for: "friend@example.com", role: "owner" },
      { for: "example.com", role: "owner" },
      { for: "friend@example.com", role: "admin" },
      { for: "" },
      {},
      { for: "@" },
      { for: "@@example.com" },
      { for: "a@b@example.com" },
      { for: "friend@example" },
      { for: "*.example.com" },
      { for: ".com" },
      { for: "example..com" },
      { for: "example.com." },
      { for: "two words" },
      { for: "exämple.com" },
      { for: "friend@example.com\u202E" },
      { for: "friend@example.com\n" },
      { for: `${"a".repeat(250)}@example.com` },
      { for: "users.noreply.github.com" },
      { for: "1+x@users.noreply.github.com" },
      { for: "1+x@Users.NoReply.github.com" },
      { for: "example.com", role: "viewer", who: "7" },
    ];

    const statuses = await Promise.all(
      bad.map(async (sent) => await status(SIGNED_IN, "POST", ALLOWED, sent))
    );

    expect(statuses).toEqual(bad.map(() => 400));
    expect(await status(SIGNED_IN, "POST", ALLOWED, { for: "nobody" })).toBe(
      404
    );
    expect(await shown()).toMatchObject({ allowed: [] });
  });

  test("takes each once, whatever its case, and nobody who may come in already", async () => {
    const { allow, shown, status } = playing();
    await allow("friend@example.com");
    await allow("example.com");
    await allow("ada");

    const again = await Promise.all(
      ["FRIEND@example.com", "@EXAMPLE.com", "ada", BOSS].map(
        async (named) =>
          await status(SIGNED_IN, "POST", ALLOWED, {
            for: named,
            role: "member",
          })
      )
    );

    expect(again).toEqual([409, 409, 409, 409]);
    const { allowed } = await shown();
    expect(allowed.map(({ role }) => role)).toEqual([
      "viewer",
      "viewer",
      "viewer",
    ]);
  });

  test("holds 100 rows at most", async () => {
    const { allow, status } = playing();

    await Promise.all(
      Array.from(
        { length: 100 },
        async (_, index) => await allow(`team-${index}.example`)
      )
    );

    const one = { for: "one-more.example" };
    expect(await status(SIGNED_IN, "POST", ALLOWED, one)).toBe(409);
    expect(await status(SIGNED_IN, "POST", ALLOWED, { for: "ada" })).toBe(409);
    expect(await status(SIGNED_IN, "DELETE", `${ALLOWED}/1`)).toBe(200);
    expect(await status(SIGNED_IN, "POST", ALLOWED, one)).toBe(201);
  });

  test.each([
    [
      "the email",
      "Friend@Example.com",
      [verified("friend@example.COM")],
      COMES_IN,
    ],
    ["the domain", "example.com", [verified("anyone@Example.com")], COMES_IN],
    [
      "one of many",
      "example.com",
      [verified("a@b.example"), verified("c@example.com")],
      COMES_IN,
    ],
    [
      "an address GitHub does not call verified",
      "example.com",
      [{ email: "friend@example.com", verified: false }],
      STAYS_OUT,
    ],
    [
      "an email not verified beside one that is",
      "friend@example.com",
      [
        { email: "friend@example.com", verified: false },
        verified("x@home.example"),
      ],
      STAYS_OUT,
    ],
    [
      "a domain below",
      "example.com",
      [verified("x@sub.example.com")],
      STAYS_OUT,
    ],
    [
      "a domain above",
      "sub.example.com",
      [verified("x@example.com")],
      STAYS_OUT,
    ],
    [
      "a longer one",
      "example.com",
      [verified("x@evil-example.com")],
      STAYS_OUT,
    ],
    [
      "one it starts",
      "example.com",
      [verified("x@example.com.evil.example")],
      STAYS_OUT,
    ],
    [
      "one in the name",
      "example.com",
      [verified("x@example.com@evil.example")],
      STAYS_OUT,
    ],
    [
      "one in quotes",
      "example.com",
      [verified('"x@example.com"@evil.example')],
      STAYS_OUT,
    ],
    ["another name", "a@example.com", [verified("aa@example.com")], STAYS_OUT],
    ["a plus", "a@example.com", [verified("a+b@example.com")], STAYS_OUT],
    [
      "a letter that becomes a k",
      "kate@k.example",
      [verified("\u212Aate@\u212A.example")],
      STAYS_OUT,
    ],
    ["no address", "example.com", [], STAYS_OUT],
  ] as const)(
    "somebody comes in by %s only when it is theirs and verified",
    async (_what, named, has, ends) => {
      const played = playing();
      addresses.set(EVE, has);
      await played.allow(named, "member");

      const { cookie } = await played.signIn(EVE);

      expect([cookie.includes("session"), roleOf(played, EVE)]).toEqual([
        ...ends,
      ]);
    }
  );

  test("GitHub is asked for addresses only while a row needs them, whatever the page sent", async () => {
    const { allow, status, toGate } = playing();

    const scopeOf = async (body: Schema.Json) => {
      const started = await toGate(
        "POST",
        SIGN_IN_PATH,
        { origin: ORIGIN, "content-type": "application/json" },
        JSON.stringify(body)
      );

      const { url } = readJson(Started, await started.text());

      return new URL(url).searchParams.get("scope");
    };

    const plain = { callbackURL: "/", provider: "github" };
    const greedy = { ...plain, scopes: ["repo", "user:email"] };

    expect([await scopeOf(plain), await scopeOf(greedy)]).toEqual([
      "read:user",
      "read:user",
    ]);

    await allow("ada");
    expect(await scopeOf(greedy)).toBe("read:user");

    const { id } = await allow("example.com");
    const asked = [await scopeOf(plain), await scopeOf(greedy)];

    for (const scope of asked) {
      expect(new Set(scope?.split(" "))).toEqual(
        new Set(["read:user", "user:email"])
      );
    }

    expect(await status(SIGNED_IN, "DELETE", `${ALLOWED}/${id}`)).toBe(200);
    expect(await scopeOf(plain)).toBe("read:user");
  });

  test("an email comes before a domain, and an account before both", async () => {
    const played = playing();
    await played.allow("example.com", "member");
    await played.allow("home.example", "viewer");
    await played.allow("eve@example.com", "viewer");
    await played.allow("bob", "viewer");
    const both = [verified("x@home.example"), verified("x@example.com")];
    addresses.set(ADA, both);
    addresses.set(BOB, both);
    addresses.set(EVE, [...both, verified("eve@example.com")]);

    await played.signIn(ADA);
    await played.signIn(BOB);
    await played.signIn(EVE);

    expect([ADA, BOB, EVE].map((id) => roleOf(played, id))).toEqual([
      "member",
      "viewer",
      "viewer",
    ]);
  });

  test("a row taken out counts at the next request of whoever is in by it, and of nobody else", async () => {
    const played = playing();
    const { allow, caller, open, signIn, status } = played;
    const domain = await allow("home.example", "member");
    const ada = await signIn(ADA);
    const bob = await signIn(BOB);
    played.people.add({ id: String(EVE), login: "eve", role: "viewer" }, 0);
    const eve = await signIn(EVE);

    expect(await played.shown()).toMatchObject({ allowed: [{ people: 2 }] });
    expect(await caller(ada.cookie)).toMatchObject({ role: "member" });

    played.people.change(String(BOB), "viewer");
    expect(await status(SIGNED_IN, "DELETE", `${ALLOWED}/${domain.id}`)).toBe(
      200
    );

    expect(await caller(ada.cookie)).toMatchObject({
      kind: "guest",
      request: "closed",
    });
    expect(await caller(bob.cookie)).toMatchObject({ kind: "guest" });
    expect(await caller(eve.cookie)).toMatchObject({ role: "viewer" });

    const after = await signIn(ADA);
    expect(after.cookie).not.toContain("session");

    await open();
    expect(await caller(ada.cookie)).toMatchObject({ request: "open" });
  });

  test("whoever an owner made an owner stays when the row they came in by goes", async () => {
    const played = playing();
    const { id } = await played.allow("home.example");
    await played.signIn(ADA);
    played.people.change(String(ADA), "owner");

    expect(await played.status(SIGNED_IN, "DELETE", `${ALLOWED}/${id}`)).toBe(
      200
    );
    expect(roleOf(played, ADA)).toBe("owner");

    played.people.change(String(ADA), "member");
    await played.signIn(ADA);
    expect(roleOf(played, ADA)).toBe("member");
  });

  test("the row of an account goes with the account, and the account with its row", async () => {
    const played = playing();
    const ada = await played.allow("ada");
    await played.allow("bob");

    expect(
      await played.status(SIGNED_IN, "DELETE", `${ALLOWED}/${ada.id}`)
    ).toBe(200);
    expect(roleOf(played, ADA)).toBe(null);
    expect(await played.status(SIGNED_IN, "DELETE", `/api/people/${BOB}`)).toBe(
      200
    );
    expect(await played.shown()).toMatchObject({ allowed: [] });
    expect(
      await played.status(SIGNED_IN, "DELETE", `${ALLOWED}/${ada.id}`)
    ).toBe(404);
  });

  test("the last owner stays, also when their row is taken out", async () => {
    const played = playing();
    const { id } = await played.allow("ada", "owner");
    played.people.remove(OWNER);

    expect(
      await played.status(ownerCalled(ADA), "DELETE", `${ALLOWED}/${id}`)
    ).toBe(409);
    expect(roleOf(played, ADA)).toBe("owner");
    expect(played.people.access.all()).toHaveLength(1);

    played.people.add({ id: OWNER, login: BOSS, role: "owner" }, 0);
    expect(
      await played.status(ownerCalled(ADA), "DELETE", `${ALLOWED}/${id}`)
    ).toBe(200);
    expect(roleOf(played, ADA)).toBe(null);
  });

  test("somebody whose address no longer matches is out at their next sign-in, or in by another row", async () => {
    const played = playing();
    await played.allow("home.example", "member");
    await played.allow("work.example", "viewer");
    addresses.set(ADA, [verified("ada@home.example")]);
    addresses.set(BOB, [verified("bob@home.example")]);
    await played.signIn(ADA);
    await played.signIn(BOB);

    addresses.set(ADA, [verified("ada@elsewhere.example")]);
    addresses.set(BOB, [verified("bob@work.example")]);
    const ada = await played.signIn(ADA);
    await played.signIn(BOB);

    expect(ada.cookie).not.toContain("session");
    expect([roleOf(played, ADA), roleOf(played, BOB)]).toEqual([
      null,
      "viewer",
    ]);
    const rows = await played.rows();
    expect(rows.slice(0, 3)).toEqual([
      ["bob", "come-in", { allowed: "work.example", role: "viewer" }, "done"],
      ["bob", "go-out", { allowed: "home.example" }, "done"],
      ["ada", "go-out", { allowed: "home.example" }, "done"],
    ]);
  });

  test("a role changed by hand is kept at the next sign-in", async () => {
    const played = playing();
    await played.allow("home.example", "member");
    await played.signIn(ADA);
    played.people.change(String(ADA), "viewer");
    await played.signIn(ADA);

    expect(roleOf(played, ADA)).toBe("viewer");
  });

  test("while GitHub does not say the addresses, nobody comes in by them and nothing changes", async () => {
    const played = playing();
    await played.allow("home.example", "member");
    const ada = await played.signIn(ADA);
    played.people.add({ id: String(BOB), login: "bob", role: "viewer" }, 0);
    const before = await played.rows();

    for (const id of [ADA, BOB, EVE]) {
      addresses.set(id, null);
    }

    const [again, bob, eve] = await Promise.all(
      [ADA, BOB, EVE].map(async (id) => await played.signIn(id))
    );

    expect(again?.cookie).not.toContain("session");
    expect(again?.returned.headers.get("location")).toContain(
      "error=unable_to_get_user_info"
    );
    expect(bob?.cookie).toContain("session");
    expect(eve?.cookie).not.toContain("session");
    expect(await played.caller(ada.cookie)).toMatchObject({ role: "member" });
    expect(await played.rows()).toEqual(before);
  });

  test("somebody signed in before the row came in is let in by it at their next sign-in", async () => {
    const played = playing();
    await played.open();
    const { cookie } = await played.signIn(ADA);
    await played.allow("home.example");

    expect(await played.caller(cookie)).toMatchObject({ kind: "guest" });

    await played.signIn(ADA);
    expect(await played.caller(cookie)).toMatchObject({ role: "viewer" });
  });

  test("somebody an owner took out comes back by no row but one for their account", async () => {
    const played = playing();
    await played.allow("home.example");
    await played.signIn(ADA);
    expect(await played.status(SIGNED_IN, "DELETE", `/api/people/${ADA}`)).toBe(
      200
    );

    const { cookie } = await played.signIn(ADA);
    expect(cookie).not.toContain("session");
    await played.allow("ada@home.example");
    await played.signIn(ADA);
    expect(roleOf(played, ADA)).toBe(null);

    await played.allow("ada", "member");
    expect(roleOf(played, ADA)).toBe("member");

    played.people.remove(String(ADA));
    played.people.add({ id: String(ADA), login: "ada", role: "viewer" }, 0);
    expect(played.people.access.isTurnedAway(String(ADA))).toBe(false);
  });

  test("the hub keeps no address it was not given, and the record none in full", async () => {
    const played = playing();
    const secret = "ada.private@home.example";
    addresses.set(ADA, [verified(secret), verified("friend@example.com")]);
    const { id } = await played.allow("Friend@example.com");
    await played.allow("home.example");
    await played.signIn(ADA);
    await played.status(SIGNED_IN, "DELETE", `${ALLOWED}/${id}`);

    const tables = [
      "people",
      "allowed",
      "came_by",
      "requests",
      "turned_away",
      "record",
    ].map((table) => played.sql(`SELECT * FROM ${table}`));

    expect(JSON.stringify(tables)).not.toContain("ada.private");
    expect(JSON.stringify(tables.at(-1)).toLowerCase()).not.toContain(
      "friend@"
    );
    expect(await played.rows()).toEqual([
      [BOSS, "remove-allowed", { allowed: "F…@example.com" }, "done"],
      ["ada", "come-in", { allowed: "F…@example.com", role: "viewer" }, "done"],
      [
        BOSS,
        "add-allowed",
        { allowed: "home.example", role: "viewer" },
        "done",
      ],
      [
        BOSS,
        "add-allowed",
        { allowed: "F…@example.com", role: "viewer" },
        "done",
      ],
    ]);
  });
});

describe.each(HUBS)("asking to join %s", (_hub, over) => {
  const playing = playingOn(over);

  test("a stranger gets no session until an owner opens the door, and none after it shuts", async () => {
    const played = playing();
    const { signIn, caller, open } = played;
    const refused = await signIn(EVE);

    expect(refused.cookie).not.toContain("session");
    expect(refused.returned.headers.get("location")).toContain(
      "error=not_allowed"
    );

    await open();
    const { cookie } = await signIn(EVE);
    expect(await caller(cookie)).toMatchObject({
      kind: "guest",
      request: "open",
    });

    await open("invited");
    expect(await caller(cookie)).toMatchObject({
      kind: "guest",
      request: "closed",
    });
    const after = await signIn(EVE);
    expect(after.cookie).not.toContain("session");
    expect(await played.join(EVE)).toBe(403);
    expect(await played.shown()).toMatchObject({
      door: "invited",
      requests: [],
    });
  });

  test("a guest asks once, waits, and is let in with the role an owner gives", async () => {
    setSystemTime(NOW);
    const played = playing();
    const { caller, join, open, rows, send, shown, signIn, status } = played;
    await open();
    const { cookie } = await signIn(EVE);

    const asked = await send(guest(EVE), "POST", ASK, {
      note: "  I work with Ada  ",
    });

    expect([asked.status, String(asked.body)]).toEqual([
      201,
      '{"request":"sent"}\n',
    ]);
    expect(await caller(cookie)).toMatchObject({ request: "sent" });
    expect(await join(EVE, "me again")).toBe(409);
    expect(await shown()).toMatchObject({
      requests: [
        {
          id: "9",
          login: "eve",
          note: "I work with Ada",
          askedAt: "2026-12-28T12:00:00.000Z",
          expiresAt: "2027-01-11T12:00:00.000Z",
        },
      ],
    });

    expect(
      await status(SIGNED_IN, "PUT", `${REQUESTS}/9`, { role: "member" })
    ).toBe(200);
    expect(await caller(cookie)).toMatchObject({ role: "member" });
    expect(await shown()).toMatchObject({ requests: [] });
    expect(await join(EVE)).toBe(409);
    expect(await rows()).toEqual([
      [BOSS, "accept-request", { person: "eve", role: "member" }, "done"],
      ["eve", "ask-to-join", {}, "done"],
      [BOSS, "change-door", { door: "requests" }, "done"],
    ]);
  });

  test("after a no they see it, cannot ask again, and come in only when an owner names them", async () => {
    const played = playing();
    const { allow, caller, join, open, rows, shown, signIn, status } = played;
    await open();
    await join(EVE, "please");

    expect(await status(SIGNED_IN, "DELETE", `${REQUESTS}/9`)).toBe(200);

    const { cookie } = await signIn(EVE);
    expect(await caller(cookie)).toMatchObject({
      kind: "guest",
      request: "refused",
    });

    const before = await rows();
    expect(before[0]).toEqual([
      BOSS,
      "refuse-request",
      { person: "eve" },
      "done",
    ]);
    expect(await join(EVE, "please, please")).toBe(403);
    setSystemTime(new Date(Date.now() + 30 * DAY_MS));
    expect(await join(EVE)).toBe(403);
    expect(await shown()).toMatchObject({ requests: [] });
    expect(await rows()).toEqual(before);

    await allow("eve");
    expect(roleOf(played, EVE)).toBe("viewer");
  });

  test("an invite lets in somebody who was told no", async () => {
    const played = playing();
    const { people } = played;
    await played.open();
    await played.join(EVE);
    people.refuse(String(EVE), Date.now());

    const { token } = Option.getOrThrow(
      people.invites.make(
        { account: null, maker: OWNER, invited: "somebody", role: "viewer" },
        Date.now()
      )
    );

    expect(
      await played.status(guest(EVE), "POST", "/api/invites/take", { token })
    ).toBe(200);
    expect(roleOf(played, EVE)).toBe("viewer");
    expect(people.access.isTurnedAway(String(EVE))).toBe(false);
  });

  test("50 wait at most, and a request ends after 14 days", async () => {
    setSystemTime(NOW);
    const { open, people, send, shown, status } = playing();
    await open();

    const from = async (id: number) =>
      await status(
        guestOf({ id: String(id), login: `user-${id}` }),
        "POST",
        ASK,
        {
          note: "",
        }
      );

    const statuses = await Promise.all(
      Array.from({ length: 60 }, async (_, index) => await from(1000 + index))
    );

    expect(statuses.filter((each) => each === 201)).toHaveLength(50);
    expect(statuses.filter((each) => each === 503)).toHaveLength(10);

    people.refuse("1000", Date.now());
    expect(await from(1000)).toBe(403);
    expect(await from(2000)).toBe(201);
    expect(await from(2001)).toBe(503);

    setSystemTime(new Date(NOW.getTime() + 14 * DAY_MS - 1));
    expect(await from(2001)).toBe(503);

    setSystemTime(new Date(NOW.getTime() + 14 * DAY_MS));

    const reply = await send(SIGNED_IN, "PUT", `${REQUESTS}/2000`, {
      role: "viewer",
    });

    expect(reply.status).toBe(404);
    expect(await shown()).toMatchObject({ requests: [] });

    setSystemTime(NOW);
    expect(await shown()).toMatchObject({ requests: [] });
    expect(await from(2000)).toBe(201);
  });

  test("a note is one line of at most 200 characters, or none", async () => {
    const { open, sql, status } = playing();
    await open();

    const bad: readonly Schema.Json[] = [
      {},
      { note: null },
      { note: 7 },
      { note: "a".repeat(201) },
      { note: "two\nlines" },
      { note: "two\u2028lines" },
      { note: "bell\u0007" },
      { note: "tab\there" },
      { note: "\u202Edesrever" },
      { note: "\uD800" },
      { note: "", role: "owner" },
      { note: "", id: "4242" },
    ];

    const statuses = await Promise.all(
      bad.map(async (sent) => await status(guest(EVE), "POST", ASK, sent))
    );

    expect(statuses).toEqual(bad.map(() => 400));
    expect(sql("SELECT * FROM requests")).toEqual([]);

    const hostile = `<img src=x onerror=alert(1)> '; DROP TABLE people; -- ${"ก".repeat(100)}`;
    expect(await status(guest(EVE), "POST", ASK, { note: hostile })).toBe(201);
    expect(sql("SELECT note FROM requests")).toEqual([{ note: hostile }]);
    expect(JSON.stringify(sql("SELECT * FROM record"))).not.toContain("DROP");
  });

  test("a request stays when the door shuts, and an owner may still answer it", async () => {
    const played = playing();
    await played.open();
    await played.join(EVE);
    await played.open("invited");
    const { status } = played;

    expect(played.people.standingOf(String(EVE))).toBe("sent");
    expect(
      await status(SIGNED_IN, "PUT", `${REQUESTS}/9`, { role: "viewer" })
    ).toBe(200);
    expect(roleOf(played, EVE)).toBe("viewer");
  });

  test("two owners who answer at once give one answer", async () => {
    const played = playing();
    const { people, status } = played;
    people.add({ id: String(ADA), login: "ada", role: "owner" }, 0);
    await played.open();
    await played.join(EVE);

    const statuses = await Promise.all([
      status(SIGNED_IN, "DELETE", `${REQUESTS}/9`),
      status(ownerCalled(ADA), "PUT", `${REQUESTS}/9`, { role: "owner" }),
    ]);

    expect(new Set(statuses)).toEqual(new Set([200, 404]));
    expect(roleOf(played, EVE)).toBe(statuses[0] === 200 ? null : "owner");
  });

  test("somebody let in another way while they waited has no request left", async () => {
    const played = playing();
    await played.open();
    await played.join(ADA);
    await played.join(BOB);
    await played.allow("ada", "member");
    await played.allow("home.example");
    await played.signIn(BOB);

    expect(await played.shown()).toMatchObject({ requests: [] });
    expect(
      await played.status(SIGNED_IN, "PUT", `${REQUESTS}/${ADA}`, {
        role: "owner",
      })
    ).toBe(404);
    expect(roleOf(played, ADA)).toBe("member");
  });
});

describe.each(HUBS)("who may change who comes in to %s", (_hub, over) => {
  const playing = playingOn(over);

  const ASKS = [
    ["GET", ACCESS, null],
    ["PUT", ACCESS, { door: "invited" }],
    ["POST", ALLOWED, { for: "other@example.com" }],
    ["DELETE", `${ALLOWED}/1`, null],
    ["PUT", `${REQUESTS}/9`, { role: "owner" }],
    ["DELETE", `${REQUESTS}/9`, null],
  ] as const;

  test("only an owner sees or changes any of it", async () => {
    const played = playing();
    await played.allow("friend@example.com");
    await played.open();
    await played.join(EVE, "a note");
    const before = await played.shown();

    const callers = [
      { ...SIGNED_IN, role: "viewer" },
      { ...SIGNED_IN, role: "member" },
      guest(EVE),
      SIGNED_OUT,
    ] as const satisfies readonly Caller[];

    const replies = await Promise.all(
      callers.map(
        async (caller) =>
          await Promise.all(
            ASKS.map(
              async ([method, url, body]) =>
                await played.send(caller, method, url, body)
            )
          )
      )
    );

    expect(replies.map((each) => each.map(({ status }) => status))).toEqual(
      [403, 403, 401, 401].map((status) => ASKS.map(() => status))
    );
    expect(JSON.stringify(replies)).not.toContain("friend");
    expect(await played.shown()).toEqual(before);

    const refused = await played.rows();

    const seen = JSON.stringify(
      refused.filter((row) => row.includes("refused"))
    );

    expect(seen).not.toContain("eve");
    expect(seen).not.toContain("friend");
  });

  test("an owner lowered once their request is let in changes nothing", async () => {
    const played = playing();
    await played.allow("friend@example.com");
    await played.open();
    await played.join(EVE, "a note");
    played.people.add({ id: String(ADA), login: "ada", role: "owner" }, 0);
    played.people.change(String(ADA), "member");
    const before = await played.shown();

    const statuses = await Promise.all(
      ASKS.slice(1).map(
        async ([method, url, body]) =>
          await played.status(ownerCalled(ADA), method, url, body)
      )
    );

    expect(statuses).toEqual([403, 403, 403, 403, 403]);
    expect(await played.shown()).toEqual(before);
  });

  test("an owner taken out while GitHub answers adds nobody", async () => {
    const database = databaseOver(memorySql());
    const others = peopleOf(database);
    others.add({ id: String(BOB), login: "bob", role: "owner" }, 0);

    const played = playing(database, () => {
      others.remove(OWNER);
    });

    expect(
      await played.status(SIGNED_IN, "POST", ALLOWED, {
        for: "ada",
        role: "owner",
      })
    ).toBe(403);
    expect(roleOf(played, ADA)).toBe(null);
    expect(played.people.access.all()).toEqual([]);
  });

  test("takes only the methods and the bodies it knows", async () => {
    const { status } = playing();

    const asks = [
      ["DELETE", ACCESS, null, 405],
      ["POST", ACCESS, null, 405],
      ["PUT", ACCESS, { door: "anyone" }, 400],
      ["PUT", ACCESS, {}, 400],
      ["PUT", ACCESS, { door: "invited", more: 1 }, 400],
      ["GET", ALLOWED, null, 405],
      ["GET", `${ALLOWED}/1`, null, 405],
      ["DELETE", `${ALLOWED}/x`, null, 404],
      ["DELETE", `${ALLOWED}/0`, null, 404],
      ["DELETE", `${ALLOWED}/1`, null, 404],
      ["POST", `${REQUESTS}/9`, null, 405],
      ["PUT", `${REQUESTS}/x`, { role: "viewer" }, 404],
      ["PUT", `${REQUESTS}/9`, {}, 400],
      ["PUT", `${REQUESTS}/9`, { role: "viewer" }, 404],
      ["DELETE", `${REQUESTS}/9`, null, 404],
      ["GET", ASK, null, 405],
      ["POST", ASK, { note: "" }, 409],
    ] as const;

    const statuses = await Promise.all(
      asks.map(
        async ([method, url, body]) =>
          await status(SIGNED_IN, method, url, body)
      )
    );

    expect(statuses).toEqual(asks.map((asked) => asked[3]));
  });
});

const elsewhereOver = (sql: Sql) =>
  peopleIn(
    databaseOver(sql),
    signInAt("https://github.example.com"),
    new Set([OWNER])
  );

test("the list, the door and the requests are of the GitHub they were made for", () => {
  const now = Date.now();
  const sql = memorySql();
  const here = peopleOf(databaseOver(sql));
  const elsewhere = elsewhereOver(sql);
  const eve = { id: String(EVE), login: "eve" };

  const row = Option.getOrThrow(
    here.allow(
      {
        kind: "email",
        who: "a@example.com",
        named: "a@example.com",
        role: "viewer",
      },
      0
    )
  );

  here.access.setDoor("requests");
  expect(here.ask(eve, "hello", now)).toBe(true);

  expect(elsewhere.access.door()).toBe("invited");
  expect(elsewhere.needsAddresses()).toBe(false);
  expect(elsewhere.access.all()).toEqual([]);
  expect(elsewhere.access.requests(now)).toEqual([]);
  expect(Result.isFailure(elsewhere.disallow(row.id))).toBe(true);
  expect(elsewhere.accept(eve.id, "owner", now)).toEqual(Option.none());
  expect(elsewhere.refuse(eve.id, now)).toEqual(Option.none());

  elsewhere.add({ ...eve, role: "viewer" }, now);
  elsewhere.remove(eve.id);
  expect(here.standingOf(eve.id)).toBe("sent");
  expect(here.access.requests(now)).toHaveLength(1);
});

test("nobody comes in, and no door is open, while the hub cannot read its lists", async () => {
  const sql = memorySql();
  let isBroken = false;

  const people = peopleOf(
    databaseOver((...asked) => {
      if (isBroken) {
        throw new Error("unable to open database file");
      }

      return sql(...asked);
    })
  );

  people.access.setDoor("requests");
  const { signIn } = signingIn(people, SIGN_IN);
  isBroken = true;

  expect(people.takesRequests()).toBe(false);
  expect(people.standingOf(String(EVE))).toBe("closed");
  expect(people.arrive({ id: "9", login: "eve" }, Option.some([]))).toBe(false);
  const { cookie } = await signIn(EVE);
  expect(cookie).not.toContain("session");
});

test("a row for an account that an older hub left without its person goes at the start", () => {
  const sql = memorySql();
  const people = peopleOf(databaseOver(sql));

  const add = (id: number) =>
    people.allow(
      {
        kind: "account",
        who: String(id),
        named: LOGINS.get(id) ?? "",
        role: "viewer",
      },
      0
    );

  add(ADA);
  add(BOB);
  sql("DELETE FROM people WHERE id = ?", String(ADA));
  const again = peopleOf(databaseOver(sql));

  expect(again.access.all().map(({ named }) => named)).toEqual(["bob"]);
});

const failing = (when: string) =>
  `CREATE TRIGGER fail ${when} BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`;

const FAILURES = [
  [
    "adding an account",
    failing("BEFORE INSERT ON people WHEN NEW.id = '8'"),
    async ({ status }) =>
      await status(SIGNED_IN, "POST", ALLOWED, { for: "bob" }),
  ],
  [
    "taking a row out with the people it let in",
    failing("BEFORE DELETE ON allowed WHEN OLD.kind = 'domain'"),
    async ({ status }) => await status(SIGNED_IN, "DELETE", `${ALLOWED}/1`),
  ],
  [
    "letting somebody in who asked",
    failing("BEFORE DELETE ON requests"),
    async ({ status }) =>
      await status(SIGNED_IN, "PUT", `${REQUESTS}/9`, { role: "viewer" }),
  ],
  [
    "saying no",
    failing("BEFORE INSERT ON turned_away"),
    async ({ status }) => await status(SIGNED_IN, "DELETE", `${REQUESTS}/9`),
  ],
  [
    "taking a person out",
    failing("BEFORE INSERT ON turned_away"),
    async ({ status }) =>
      await status(SIGNED_IN, "DELETE", `/api/people/${ADA}`),
  ],
] as const satisfies readonly (readonly [
  string,
  string,
  (
    played: Pick<ReturnType<ReturnType<typeof playingOn>>, "status">
  ) => Promise<number>,
])[];

const KEPT = ["people", "allowed", "came_by", "requests", "turned_away"];

const keptIn = (sql: Sql) =>
  JSON.stringify(KEPT.map((table) => sql(`SELECT * FROM ${table}`)));

const onDisk = () =>
  databaseIn(databaseFile(mkdtempSync(path.join(tmpdir(), "hub-access-"))));

test.each(FAILURES)(
  "%s is all or nothing when a write fails, on devbox hub",
  async (_what, trigger, act) => {
    const played = playingOn(machineOver)(onDisk());
    await played.allow("home.example");
    await played.signIn(ADA);
    await played.open();
    await played.join(EVE);
    const before = keptIn(played.sql);
    played.sql(trigger);

    expect(await act(played)).toBe(503);
    expect(keptIn(played.sql)).toBe(before);

    played.sql("DROP TRIGGER fail");
    expect(await act(played)).toBeLessThan(300);
    expect(keptIn(played.sql)).not.toBe(before);
  }
);

test.each([
  ["the row that says so in the record", failing("BEFORE INSERT ON record")],
  ["what they came in by", failing("BEFORE INSERT ON came_by")],
])(
  "nobody comes in by the list when %s cannot be kept",
  async (_what, trigger) => {
    const played = playingOn(machineOver)(onDisk());
    await played.allow("home.example");
    played.sql(trigger);
    const { cookie } = await played.signIn(ADA);

    expect(cookie).not.toContain("session");
    expect(roleOf(played, ADA)).toBe(null);

    played.sql("DROP TRIGGER fail");
    await played.signIn(ADA);
    expect(roleOf(played, ADA)).toBe("viewer");
  }
);

test("a first sign-in by the list that fails leaves the next one to work", async () => {
  const sql = memorySql();
  let isFull = true;

  const people = peopleOf(
    databaseOver((...asked) => {
      if (isFull && asked[0].startsWith("UPDATE record")) {
        throw new Error("database or disk is full");
      }

      return sql(...asked);
    })
  );

  const domain = { kind: "domain", who: "home.example" } as const;
  people.allow({ ...domain, named: domain.who, role: "viewer" }, 0);
  const { signIn } = signingIn(people, SIGN_IN);
  await signIn(ADA);
  expect(roleOf({ people }, ADA)).toBe(null);

  isFull = false;
  await signIn(ADA);
  expect(roleOf({ people }, ADA)).toBe("viewer");
});

test("on the Worker a stranger asks, is let in, and is out again with nothing half done", async () => {
  const hub = durableObject({
    HUB_GITHUB_URL: GITHUB,
    HUB_GITHUB_API_URL: GITHUB,
  });

  const owner = await walkSignIn(hub.send, ORIGIN, OWNER_ID);

  const asking = async (
    cookie: string,
    method: string,
    url: string,
    body: Schema.Json = null
  ) => {
    const answer = await hub.send(
      method,
      url,
      { cookie, origin: ORIGIN },
      body === null ? "" : JSON.stringify(body)
    );

    return { status: answer.status, body: await answer.text() };
  };

  const shut = await walkSignIn(hub.send, ORIGIN, EVE);
  expect(shut.cookie).not.toContain("session");

  await asking(owner.cookie, "PUT", ACCESS, { door: "requests" });
  const eve = await walkSignIn(hub.send, ORIGIN, EVE);

  expect(await asking(eve.cookie, "GET", "/api/machines")).toMatchObject({
    status: 401,
  });
  expect(await asking(eve.cookie, "POST", ASK, { note: "hi" })).toMatchObject({
    status: 201,
  });
  hub.restart();

  const who = await asking(eve.cookie, "GET", "/api/login");
  expect(JSON.parse(who.body)).toMatchObject({
    user: null,
    guest: { login: "eve", request: "sent" },
  });

  hub.sql(failing("BEFORE DELETE ON requests"));
  expect(
    await asking(owner.cookie, "PUT", `${REQUESTS}/9`, { role: "member" })
  ).toMatchObject({ status: 503 });
  expect(hub.sql("SELECT id FROM people")).toHaveLength(1);
  hub.sql("DROP TRIGGER fail");
  expect(
    await asking(owner.cookie, "PUT", `${REQUESTS}/9`, { role: "member" })
  ).toMatchObject({ status: 200 });
  expect(await asking(eve.cookie, "GET", "/api/machines")).toMatchObject({
    status: 200,
  });

  await asking(owner.cookie, "POST", ALLOWED, { for: "home.example" });
  const ada = await walkSignIn(hub.send, ORIGIN, ADA);
  expect(await asking(ada.cookie, "GET", "/api/machines")).toMatchObject({
    status: 200,
  });

  hub.sql(failing("BEFORE DELETE ON allowed"));
  expect(await asking(owner.cookie, "DELETE", `${ALLOWED}/1`)).toMatchObject({
    status: 503,
  });
  expect(hub.sql("SELECT id FROM people")).toHaveLength(3);
  hub.sql("DROP TRIGGER fail");
  expect(await asking(owner.cookie, "DELETE", `${ALLOWED}/1`)).toMatchObject({
    status: 200,
  });
  expect(await asking(ada.cookie, "GET", "/api/machines")).toMatchObject({
    status: 401,
  });
});

test("the Worker reads 2048 bytes about who comes in and no more, from anybody", async () => {
  const hub = durableObject();
  const { cookie } = await walkSignIn(hub.send, ORIGIN, OWNER_ID);
  const body = JSON.stringify({ door: "invited" });

  const answers = await Promise.all(
    [2048, 2049].map(
      async (bytes) =>
        await hub.send(
          "PUT",
          ACCESS,
          { cookie, origin: ORIGIN },
          body.padEnd(bytes)
        )
    )
  );

  expect(answers.map(({ status }) => status)).toEqual([200, 413]);
});
