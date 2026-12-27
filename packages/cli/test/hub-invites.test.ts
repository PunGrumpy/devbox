import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Option, Result, Schema } from "effect";
import { constVoid } from "effect/Function";

import { databaseFile, databaseIn } from "../src/hub/database-file.ts";
import { gateOf, githubSignInOf } from "../src/hub/github.ts";
import type { Invite } from "../src/hub/invites.ts";
import type { Caller } from "../src/hub/login.ts";
import { peopleIn } from "../src/hub/people.ts";
import type { People } from "../src/hub/people.ts";
import { recordIn } from "../src/hub/record.ts";
import type { Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { guestOf, SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import { durableObject, ORIGIN } from "./support/durable-object.ts";
import {
  githubSettings,
  OWNER_ID,
  STRANGER_ID,
  walkSignIn,
} from "./support/github.ts";
import { received } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { databaseOver, memorySql } from "./support/record.ts";
import "./support/tmp.ts";

const HUBS = [
  ["devbox hub", machineOver],
  ["the hub on Cloudflare", workerOver],
] as const;

const INVITES = "/api/invites";
const TAKE = "/api/invites/take";
const DAY_MS = 24 * 60 * 60 * 1000;
const LOOK = "/api/invites/look";
const EMAIL = "friend@example.com";
const EMAIL_IN_RECORD = "f…@example.com";

const SIGN_IN = Result.getSuccess(githubSignInOf(githubSettings(ORIGIN)));

const FRIEND = { id: "7", login: "made-up-friend" };
const FRIEND_ASKS = guestOf(FRIEND);
const STRANGER_ASKS = guestOf({ id: "9999", login: "user-9999" });

const Invited = Schema.Struct({
  id: Schema.String,
  for: Schema.String,
  role: Schema.String,
  expiresAt: Schema.String,
  link: Schema.String,
});

const Looked = Schema.Struct({
  login: Schema.NullOr(Schema.String),
  role: Schema.String,
  expiresAt: Schema.String,
  by: Schema.NullOr(Schema.String),
});

const Listed = Schema.Struct({ invites: Schema.Array(Schema.Json) });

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

const tokenIn = (link: string) => {
  const { hash, origin, pathname, search } = new URL(link);

  expect(`${origin}${pathname}${search}`).toBe(`${ORIGIN}/`);
  expect(hash).toStartWith("#/invite/");

  return hash.slice("#/invite/".length);
};

const IS_FRIEND = Effect.succeed(
  Option.some({
    status: 200,
    body: JSON.stringify({ ...FRIEND, id: 7, type: "User" }),
  })
);

const FRIEND_OWNS = {
  ...FRIEND_ASKS,
  kind: "signed-in",
  role: "owner",
} as const satisfies Caller;

const MAKER = String(OWNER_ID);

const madeIn = (
  { invites }: ReturnType<typeof peopleOver>,
  { account = null, maker = MAKER }: Partial<Pick<Invite, "account" | "maker">>,
  now = Date.now()
) =>
  Option.getOrThrow(
    invites.make({ account, maker, invited: "somebody", role: "viewer" }, now)
  );

const elsewhereOver = (sql: Sql) =>
  peopleIn(
    databaseOver(sql),
    Result.getSuccess(
      githubSignInOf(
        githubSettings(ORIGIN, [OWNER_ID], "https://github.example.com")
      )
    ),
    new Set([MAKER])
  );

const LEAVING = [
  [
    "taken out",
    (people: People) => {
      people.remove(FRIEND.id);
    },
  ],
  [
    "made a member",
    (people: People) => {
      people.change(FRIEND.id, "member");
    },
  ],
] as const;

const peopleOver = (sql: Sql) =>
  peopleIn(databaseOver(sql), SIGN_IN, new Set([String(OWNER_ID)]));

afterEach(() => {
  setSystemTime();
});

type Over = (typeof HUBS)[number][1];

const playingOn =
  (over: Over) =>
  (answer = IS_FRIEND, sql: Sql = memorySql()) => {
    const people = peopleOver(sql);

    const { ask } = over({
      people,
      record: recordIn(databaseOver(sql)),
      request: () => answer,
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

    const invite = async (guest: string, role: Role = "member") => {
      const reply = await send(SIGNED_IN, "POST", INVITES, {
        role,
        for: guest,
      });

      expect(reply.status).toBe(201);
      const made = readJson(Invited, String(reply.body));

      return { ...made, token: tokenIn(made.link) };
    };

    return {
      invite,
      people,
      send,
      sql,
      status,
      listed: async () => {
        const reply = await send(SIGNED_IN, "GET", INVITES);

        return readJson(Listed, String(reply.body)).invites;
      },
      rows: async () => {
        const reply = await send(SIGNED_IN, "GET", "/api/record");

        return readJson(Rows, String(reply.body)).rows;
      },
      take: async (caller: Caller, token: string) =>
        await send(caller, "POST", TAKE, { token }),
    };
  };

type Played = ReturnType<ReturnType<typeof playingOn>>;

describe.each(HUBS)("invites on %s", (_hub, over) => {
  const playing = playingOn(over);

  test("the person a login names comes in by the link, and the record says so", async () => {
    setSystemTime(new Date("2026-12-28T12:00:00.000Z"));
    const { invite, listed, people, rows, take } = playing();
    const { token, link: _, ...made } = await invite("Made-Up-Friend");

    expect(made).toEqual({
      id: "1",
      for: FRIEND.login,
      role: "member",
      expiresAt: "2026-12-31T12:00:00.000Z",
    });
    expect(await listed()).toEqual([made]);

    const taken = await take(FRIEND_ASKS, token);

    expect([taken.status, String(taken.body)]).toEqual([
      200,
      '{"role":"member"}\n',
    ]);
    expect(people.find(FRIEND.id)).toEqual(
      Option.some({ ...FRIEND, role: "member" })
    );
    expect(await listed()).toEqual([]);
    expect(await rows()).toEqual([
      {
        by: { login: FRIEND.login },
        action: "take-invite",
        about: { invite: FRIEND.login, role: "member" },
        outcome: "done",
      },
      {
        by: { login: SIGNED_IN.user.login },
        action: "add-invite",
        about: { invite: "Made-Up-Friend", role: "member" },
        outcome: "done",
      },
    ]);
  });

  test("the hub keeps only a hash of 32 random bytes, and its record none of it", async () => {
    const { invite, listed, send, sql, take } = playing();
    const { token } = await invite(EMAIL);
    const kept = JSON.stringify(sql("SELECT * FROM invites"));

    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(kept).toContain(createHash("sha256").update(token).digest("hex"));
    expect(kept).not.toContain(token);
    expect(JSON.stringify(await listed())).not.toContain(token);

    const refused = await take(SIGNED_IN, token);
    const taken = await take(STRANGER_ASKS, token);
    const again = await take(FRIEND_ASKS, token);
    const record = await send(SIGNED_IN, "GET", "/api/record");

    expect(
      [refused, taken, again, record].map(({ body }) => String(body)).join("")
    ).not.toContain(token);
    expect(JSON.stringify(sql("SELECT * FROM record"))).not.toContain(token);
  });

  test("whoever opens the link of an email first takes it, and the record names them", async () => {
    const { invite, people, rows, take } = playing();
    const { token } = await invite(EMAIL, "viewer");

    expect(await take(STRANGER_ASKS, token)).toMatchObject({ status: 200 });
    expect(people.roleOf("9999")).toEqual(Option.some("viewer"));
    expect(await rows()).toContainEqual({
      by: { login: "user-9999" },
      action: "take-invite",
      about: { invite: EMAIL_IN_RECORD, role: "viewer" },
      outcome: "done",
    });
  });

  test.each(["viewer", "member", "owner"] as const)(
    "an invite to be %s that names a login is for that account only",
    async (role) => {
      const { invite, people, take } = playing();
      const { token } = await invite(FRIEND.login, role);

      expect(await take(STRANGER_ASKS, token)).toMatchObject({ status: 403 });
      expect(people.roleOf("9999")).toEqual(Option.none());

      expect(await take(FRIEND_ASKS, token)).toMatchObject({ status: 200 });
      expect(people.roleOf(FRIEND.id)).toEqual(Option.some(role));
    }
  );

  test("two who take one at once: one comes in, and the other is told it is gone", async () => {
    const { invite, people, take } = playing();
    const { token } = await invite(EMAIL);

    const taken = await Promise.all(
      [FRIEND_ASKS, STRANGER_ASKS].map(
        async (caller) => await take(caller, token)
      )
    );

    expect(new Set(taken.map(({ status }) => status))).toEqual(
      new Set([200, 404])
    );
    expect(people.all()).toHaveLength(2);
  });

  test("used, withdrawn, replaced, expired and unknown are refused in the same words", async () => {
    const { invite, people, rows, status, take } = playing();
    const used = await invite("used@example.com");
    const withdrawn = await invite("withdrawn@example.com");
    const replaced = await invite("replaced@example.com");
    const fresh = await invite("REPLACED@example.com", "viewer");
    const expired = await invite("expired@example.com");

    expect(fresh.id).toBe(replaced.id);
    expect(await take(FRIEND_ASKS, used.token)).toMatchObject({ status: 200 });
    expect(
      await status(SIGNED_IN, "DELETE", `${INVITES}/${withdrawn.id}`)
    ).toBe(200);
    const before = await rows();

    const early = await Promise.all(
      [used, withdrawn, replaced].map(
        async ({ token }) => await take(STRANGER_ASKS, token)
      )
    );

    setSystemTime(new Date(Date.now() + 3 * DAY_MS + 1000));

    const late = await Promise.all(
      [expired.token, "A".repeat(43), "x", ""].map(
        async (token) => await take(STRANGER_ASKS, token)
      )
    );

    const said = [...early, ...late].map(
      ({ body, status: code }) => `${code} ${String(body)}`
    );

    expect(new Set(said).size).toBe(1);
    expect(said[0]).toStartWith("404 ");
    expect(people.roleOf("9999")).toEqual(Option.none());
    expect(await rows()).toEqual(before);
  });

  test("somebody who has a role keeps it, and leaves the invite for another", async () => {
    const { invite, people, take } = playing();
    const { token } = await invite(EMAIL, "viewer");

    expect(await take(SIGNED_IN, token)).toMatchObject({ status: 409 });
    expect(people.roleOf(String(OWNER_ID))).toEqual(Option.some("owner"));
    expect(await take(FRIEND_ASKS, token)).toMatchObject({ status: 200 });
  });

  test("only an owner lists, makes or withdraws one", async () => {
    const { invite, listed, rows, status } = playing();
    const { id } = await invite(EMAIL);
    const before = await listed();

    const asks = [
      ["GET", INVITES, null],
      ["POST", INVITES, { for: "other@example.com", role: "viewer" }],
      ["DELETE", `${INVITES}/${id}`, null],
    ] as const;

    const callers = [
      { ...SIGNED_IN, role: "viewer" },
      { ...SIGNED_IN, role: "member" },
      FRIEND_ASKS,
      SIGNED_OUT,
    ] as const satisfies readonly Caller[];

    const statuses = await Promise.all(
      callers.map(
        async (caller) =>
          await Promise.all(
            asks.map(
              async ([method, url, body]) =>
                await status(caller, method, url, body)
            )
          )
      )
    );

    expect(statuses).toEqual([
      [403, 403, 403],
      [403, 403, 403],
      [401, 401, 401],
      [401, 401, 401],
    ]);
    expect(await listed()).toEqual(before);

    const refused = await rows();

    const about = refused.flatMap((row) =>
      row.outcome === "refused" ? [row.about] : []
    );

    expect(about).toEqual([{}, { role: "viewer" }, {}, { role: "viewer" }]);
    expect(await status(SIGNED_IN, "DELETE", `${INVITES}/${id}`)).toBe(200);
    expect(await status(SIGNED_IN, "DELETE", `${INVITES}/${id}`)).toBe(404);
    expect(await rows()).toContainEqual({
      by: { login: SIGNED_IN.user.login },
      action: "remove-invite",
      about: { invite: EMAIL_IN_RECORD },
      outcome: "done",
    });
  });

  test("a hub holds 50 open invites, and an old one makes room by its end", async () => {
    const { invite, listed, status } = playing();
    const one = { for: "one-more@example.com", role: "viewer" };

    await Promise.all(
      Array.from(
        { length: 50 },
        async (_, index) => await invite(`friend-${index}@example.com`)
      )
    );

    expect(await status(SIGNED_IN, "POST", INVITES, one)).toBe(409);
    await invite("friend-7@example.com", "viewer");
    expect(await listed()).toHaveLength(50);

    setSystemTime(new Date(Date.now() + 3 * DAY_MS + 1000));
    expect(await status(SIGNED_IN, "POST", INVITES, one)).toBe(201);
    expect(await listed()).toHaveLength(1);
  });

  test.each(LEAVING)(
    "an owner %s leaves no invite of theirs open, nor when they own the hub again",
    async (_how, lower) => {
      const { listed, people, send, take } = playing();
      people.add({ ...FRIEND, role: "owner" }, 0);

      const reply = await send(FRIEND_OWNS, "POST", INVITES, {
        for: "accomplice@example.com",
        role: "member",
      });

      const token = tokenIn(readJson(Invited, String(reply.body)).link);
      lower(people);

      expect(await take(STRANGER_ASKS, token)).toMatchObject({ status: 404 });
      expect(await listed()).toEqual([]);

      people.add({ ...FRIEND, role: "owner" }, 0);
      people.change(FRIEND.id, "owner");
      expect(await take(STRANGER_ASKS, token)).toMatchObject({ status: 404 });
      expect(await listed()).toEqual([]);
    }
  );

  test.each(LEAVING)(
    "an owner %s once their request is let in changes no invite",
    async (_how, lower) => {
      const { invite, listed, people, rows, status } = playing();
      const { id } = await invite(EMAIL);
      people.add({ ...FRIEND, role: "owner" }, 0);
      lower(people);
      const sent = { for: "accomplice@example.com", role: "member" };

      expect(await status(FRIEND_OWNS, "POST", INVITES, sent)).toBe(403);
      expect(await status(FRIEND_OWNS, "DELETE", `${INVITES}/${id}`)).toBe(403);
      expect(await listed()).toHaveLength(1);

      const [withdrawing, making] = await rows();

      expect([withdrawing?.about, making?.about]).toEqual([
        {},
        { role: "member" },
      ]);
    }
  );

  test("shows whoever holds a link what it is for, and changes nothing", async () => {
    const { invite, people, rows, send, sql, take } = playing();
    people.add({ ...FRIEND, role: "owner" }, 0);

    const reply = await send(FRIEND_OWNS, "POST", INVITES, {
      for: EMAIL,
      role: "member",
    });

    const made = readJson(Invited, String(reply.body));
    const token = tokenIn(made.link);

    const before = JSON.stringify([
      sql("SELECT * FROM invites"),
      await rows(),
      people.all(),
    ]);

    const looks = await Promise.all(
      [SIGNED_OUT, FRIEND_ASKS, SIGNED_IN].map(
        async (caller) => await send(caller, "POST", LOOK, { token })
      )
    );

    for (const { body, status } of looks) {
      expect(status).toBe(200);
      expect(String(body)).not.toContain("example.com");
      expect(readJson(Looked, String(body))).toEqual({
        login: null,
        role: "member",
        expiresAt: made.expiresAt,
        by: FRIEND.login,
      });
    }

    expect(
      JSON.stringify([sql("SELECT * FROM invites"), await rows(), people.all()])
    ).toBe(before);
    expect(await take(STRANGER_ASKS, token)).toMatchObject({ status: 200 });

    people.remove(FRIEND.id);
    const own = await invite(FRIEND.login, "owner");
    const looked = await send(SIGNED_OUT, "POST", LOOK, { token: own.token });

    expect(readJson(Looked, String(looked.body))).toMatchObject({
      login: FRIEND.login,
      by: null,
    });
  });

  test("says the same of every dead link, looked at or taken", async () => {
    const { invite, listed, send, status, take } = playing();
    const used = await invite("used@example.com");
    const withdrawn = await invite("withdrawn@example.com");
    const replaced = await invite("replaced@example.com");
    await invite("replaced@example.com");
    const expired = await invite("expired@example.com");
    await take(FRIEND_ASKS, used.token);
    await status(SIGNED_IN, "DELETE", `${INVITES}/${withdrawn.id}`);
    setSystemTime(new Date(Date.now() + 3 * DAY_MS));

    const dead = [
      used.token,
      withdrawn.token,
      replaced.token,
      expired.token,
      "A".repeat(43),
      "x",
      "",
    ];

    const replies = await Promise.all([
      ...dead.map(
        async (token) => await send(SIGNED_OUT, "POST", LOOK, { token })
      ),
      take(STRANGER_ASKS, expired.token),
    ]);

    const said = replies.map(
      (reply) => `${reply.status} ${String(reply.body)}`
    );

    expect(new Set(said).size).toBe(1);
    expect(said[0]).toStartWith("404 ");
    expect(await listed()).toEqual([]);
  });

  test("takes a look from no page on another site, and only as a POST of a token", async () => {
    const { ask } = over({ people: peopleOver(memorySql()) });
    const body = JSON.stringify({ token: "x" });
    const headers = { origin: "https://evil.example.com" };

    const replies = await Promise.all([
      ask("POST", LOOK, { body, headers, caller: SIGNED_OUT }),
      ask("GET", `${LOOK}?token=x`, { caller: SIGNED_OUT }),
      ask("POST", LOOK, { body: "{}", caller: SIGNED_OUT }),
    ]);

    expect(replies.map(({ status }) => status)).toEqual([403, 405, 400]);
  });

  test.each([
    ["listed", async ({ listed }: Played) => await listed()],
    [
      "looked at",
      async ({ send }: Played, token: string) =>
        await send(SIGNED_OUT, "POST", LOOK, { token }),
    ],
    [
      "tried",
      async ({ take }: Played, token: string) =>
        await take(STRANGER_ASKS, token),
    ],
    [
      "asked for by a sign-in",
      async ({ people }: Played) =>
        await Promise.resolve(people.isInvited("9999")),
    ],
  ])(
    "one %s past its end stays shut when the clock goes back",
    async (_how, see) => {
      const played = playing();
      const now = Date.now();
      setSystemTime(new Date(now));
      const { token } = await played.invite(EMAIL);

      setSystemTime(new Date(now + 3 * DAY_MS - 1));
      expect(played.people.isInvited("9999")).toBe(true);

      setSystemTime(new Date(now + 3 * DAY_MS));
      await see(played, token);

      setSystemTime(new Date(now + 1000));
      expect(played.people.isInvited("9999")).toBe(false);
      expect(await played.take(STRANGER_ASKS, token)).toMatchObject({
        status: 404,
      });
    }
  );

  test("somebody taken out cannot come back by an invite for their account", async () => {
    const { invite, people, take } = playing();
    const own = await invite(FRIEND.login, "owner");
    people.add({ ...FRIEND, role: "viewer" }, 0);
    people.remove(FRIEND.id);

    expect(await take(FRIEND_ASKS, own.token)).toMatchObject({ status: 404 });
  });

  test("an owner taken out while GitHub answers invites nobody", async () => {
    const people = peopleOver(memorySql());
    people.add({ ...FRIEND, role: "owner" }, 0);

    const { ask } = over({
      people,
      request: () =>
        Effect.suspend(() => {
          people.remove(String(OWNER_ID));

          return IS_FRIEND;
        }),
    });

    const reply = await ask("POST", INVITES, {
      body: JSON.stringify({ for: "another", role: "viewer" }),
    });

    expect(reply.status).toBe(403);
    expect(people.invites.all(Date.now())).toEqual([]);
  });

  test("invites nobody who may use the hub already, nor a login GitHub does not know", async () => {
    const { people, status } = playing();
    people.add({ ...FRIEND, role: "viewer" }, 0);
    const sent = { for: FRIEND.login, role: "owner" };

    expect(await status(SIGNED_IN, "POST", INVITES, sent)).toBe(409);

    const unknown = playing(
      Effect.succeed(Option.some({ status: 404, body: "{}" }))
    );

    expect(await unknown.status(SIGNED_IN, "POST", INVITES, sent)).toBe(404);
    expect(await unknown.listed()).toEqual([]);
  });

  test("takes only a login or an email, a role there is, and nothing else", async () => {
    const { listed, status } = playing();

    const bad: readonly Schema.Json[] = [
      { for: EMAIL, role: "owner" },
      { for: EMAIL, role: "admin" },
      { for: EMAIL },
      { for: "", role: "viewer" },
      { for: "two words", role: "viewer" },
      { for: "a@b@example.com", role: "viewer" },
      { for: "friend@example.com\u202E", role: "viewer" },
      { for: `${"a".repeat(250)}@example.com`, role: "viewer" },
      { for: EMAIL, role: "viewer", account: "7" },
    ];

    const statuses = await Promise.all(
      bad.map(async (sent) => await status(SIGNED_IN, "POST", INVITES, sent))
    );

    expect(statuses).toEqual(bad.map(() => 400));
    expect(await status(SIGNED_IN, "PUT", INVITES)).toBe(405);
    expect(await status(SIGNED_IN, "GET", `${INVITES}/1`)).toBe(405);
    expect(await status(SIGNED_IN, "DELETE", `${INVITES}/x`)).toBe(404);
    expect(await status(FRIEND_ASKS, "GET", `${TAKE}?token=x`)).toBe(405);
    expect(await status(FRIEND_ASKS, "POST", TAKE, {})).toBe(400);
    expect(await status(SIGNED_OUT, "POST", TAKE, { token: "x" })).toBe(401);
    expect(await listed()).toEqual([]);
  });

  test("lets nobody in, and keeps the invite, while the record cannot be written", async () => {
    const sql = memorySql();
    let isFull = false;

    const { invite, people, take } = playing(IS_FRIEND, (...asked) => {
      if (isFull && asked[0].startsWith("INSERT INTO record")) {
        throw new Error("database or disk is full");
      }

      return sql(...asked);
    });

    const { token } = await invite(EMAIL);
    isFull = true;
    expect(await take(FRIEND_ASKS, token)).toMatchObject({ status: 503 });
    expect(people.roleOf(FRIEND.id)).toEqual(Option.none());

    isFull = false;
    expect(await take(FRIEND_ASKS, token)).toMatchObject({ status: 200 });
  });
});

const signingIn = (people: ReturnType<typeof peopleOver>) => {
  const gate = gateOf(SIGN_IN, people);

  return {
    signIn: async (id: number) =>
      await walkSignIn(
        async (method, url, headers, body) => {
          const answer = await gate(received(method, url, headers, body));

          if (!(answer instanceof Response)) {
            throw new TypeError(`the hub routed ${method} ${url}`);
          }

          return answer;
        },
        ORIGIN,
        id
      ),
    caller: async (cookie: string) => {
      const answer = await gate(received("GET", "/api/login", { cookie }));

      return answer instanceof Response ? null : answer.caller;
    },
  };
};

test("an invite for one account is not used up by another, nor by somebody with a role", () => {
  const people = peopleOver(memorySql());
  const { token } = madeIn(people, { account: FRIEND.id }, 0);
  const open = madeIn(people, {}, 0);
  const owner = { id: MAKER, login: "made-up-owner" };

  expect(people.comeIn(token, { id: "9999", login: "x" }, 1)).toEqual(
    Option.none()
  );
  expect(people.comeIn(open.token, owner, 1)).toEqual(Option.none());
  expect(people.roleOf(MAKER)).toEqual(Option.some("owner"));
  expect(people.invites.all(1)).toHaveLength(2);
  expect(people.comeIn(token, FRIEND, 1)).toEqual(Option.some("viewer"));
});

test("nobody is invited while the hub cannot read its invites", () => {
  const sql = memorySql();
  let isBroken = false;

  const people = peopleOver((...asked) => {
    if (isBroken) {
      throw new Error("unable to open database file");
    }

    return sql(...asked);
  });

  madeIn(people, { account: FRIEND.id }, Date.now());
  expect(people.isInvited(FRIEND.id)).toBe(true);

  isBroken = true;
  expect(people.isInvited(FRIEND.id)).toBe(false);
});

test("invites are of the GitHub they were made for, and no other touches them", () => {
  const sql = memorySql();
  const here = peopleOver(sql);
  const elsewhere = elsewhereOver(sql);
  here.add({ ...FRIEND, role: "owner" }, 0);
  elsewhere.add({ ...FRIEND, role: "owner" }, 0);
  const { invite, token } = madeIn(here, { maker: FRIEND.id }, 0);
  madeIn(here, { account: "9999" }, 0);
  elsewhere.add({ id: "9999", login: "x", role: "viewer" }, 0);

  expect(elsewhere.invites.all(1)).toEqual([]);
  expect(elsewhere.invites.find(invite.id, 1)).toEqual(Option.none());
  expect(elsewhere.invites.heldBy(token, 1)).toEqual(Option.none());
  expect(elsewhere.invites.withdraw(invite.id, 1)).toEqual(Option.none());
  expect(elsewhere.comeIn(token, { id: "8", login: "y" }, 1)).toEqual(
    Option.none()
  );

  elsewhere.remove(FRIEND.id);
  elsewhere.remove("9999");
  madeIn(elsewhere, {}, 1);
  expect(here.invites.all(1)).toHaveLength(2);
});

const REFUSE_STRANGER = `CREATE TRIGGER refuse BEFORE INSERT ON people WHEN NEW.id = '9999'
  BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`;

test("an invite outlives a failure to add who took it, on devbox hub", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "hub-invites-"));
  const database = databaseIn(databaseFile(home));
  const people = peopleIn(database, SIGN_IN, new Set([MAKER]));
  const { ask } = machineOver({ people, record: recordIn(database) });
  const { token } = madeIn(people, {});
  const taking = { body: JSON.stringify({ token }), caller: STRANGER_ASKS };
  database.sql(REFUSE_STRANGER);

  expect(await ask("POST", TAKE, taking)).toMatchObject({ status: 503 });
  expect(people.invites.all(Date.now())).toHaveLength(1);

  const { body } = await ask("GET", "/api/record");
  expect(readJson(Rows, String(body)).rows).toMatchObject([
    { action: "take-invite", outcome: "failed" },
  ]);

  database.sql("DROP TRIGGER refuse");
  expect(await ask("POST", TAKE, taking)).toMatchObject({ status: 200 });
  expect(people.invites.all(Date.now())).toEqual([]);
  expect(people.roleOf("9999")).toEqual(Option.some("viewer"));
});

describe("a GitHub account the hub gives no role", () => {
  test.each([
    ["nobody is invited", constVoid],
    [
      "the only invite is for another account",
      (sql: Sql) => {
        madeIn(peopleOver(sql), { account: FRIEND.id });
      },
    ],
    [
      "the only invite is past its end",
      (sql: Sql) => {
        madeIn(peopleOver(sql), {}, Date.now() - 3 * DAY_MS);
      },
    ],
    [
      "whoever made the only invite was lowered by an older hub",
      (sql: Sql) => {
        const people = peopleOver(sql);
        people.add({ ...FRIEND, role: "owner" }, 0);
        madeIn(people, { maker: FRIEND.id });
        sql("UPDATE people SET role = 'member' WHERE id = ?", FRIEND.id);
      },
    ],
    [
      "the only invite is for the people of another GitHub",
      (sql: Sql) => {
        madeIn(elsewhereOver(sql), {});
      },
    ],
    [
      "whoever made the only invite is an owner on another GitHub alone",
      (sql: Sql) => {
        elsewhereOver(sql).add({ ...FRIEND, role: "owner" }, 0);
        madeIn(peopleOver(sql), { maker: FRIEND.id });
      },
    ],
  ])("gets no session while %s", async (_when, invite) => {
    const sql = memorySql();
    invite(sql);
    const people = peopleOver(sql);

    const { cookie, returned } = await signingIn(people).signIn(STRANGER_ID);

    expect(returned.headers.get("location")).toContain("error=not_allowed");
    expect(cookie).not.toContain("session");
  });

  test.each([
    ["it may take", null],
    ["is for it", String(STRANGER_ID)],
  ])(
    "comes in as a guest while an invite is open that %s, and not after",
    async (_which, account) => {
      const people = peopleOver(memorySql());
      const { caller, signIn } = signingIn(people);

      const { invite } = madeIn(people, { account });

      const { cookie } = await signIn(STRANGER_ID);

      expect(await caller(cookie)).toMatchObject({
        kind: "guest",
        user: { id: String(STRANGER_ID), login: "user-9999" },
      });

      people.invites.withdraw(invite.id, Date.now());
      const after = await signIn(STRANGER_ID);

      expect(after.cookie).not.toContain("session");
    }
  );
});

test("on the Worker a stranger signs in by an invite, takes it and sees the machines", async () => {
  const hub = durableObject();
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

  const made = await asking(owner.cookie, "POST", INVITES, {
    for: EMAIL,
    role: "viewer",
  });

  const token = tokenIn(readJson(Invited, made.body).link);
  const { cookie } = await walkSignIn(hub.send, ORIGIN, STRANGER_ID);

  expect(await asking(cookie, "GET", "/api/machines")).toMatchObject({
    status: 401,
  });

  const who = await asking(cookie, "GET", "/api/login");

  expect(JSON.parse(who.body)).toMatchObject({
    user: null,
    guest: { login: "user-9999" },
  });

  hub.restart();
  hub.sql(REFUSE_STRANGER);
  expect(await asking(cookie, "POST", TAKE, { token })).toMatchObject({
    status: 503,
  });
  expect(hub.sql("SELECT id FROM invites")).toHaveLength(1);

  hub.sql("DROP TRIGGER refuse");
  expect(await asking(cookie, "POST", TAKE, { token })).toMatchObject({
    status: 200,
  });
  expect(hub.sql("SELECT id FROM invites")).toEqual([]);
  expect(await asking(cookie, "GET", "/api/machines")).toMatchObject({
    status: 200,
  });
  expect(await asking(cookie, "POST", "/api/logout")).toMatchObject({
    status: 200,
  });
  expect(hub.stored()).not.toContain(token);
});

test("the Worker reads 1024 bytes about an invite and no more, from anybody", async () => {
  const hub = durableObject();
  const token = JSON.stringify({ token: "x" });

  const answers = await Promise.all(
    [1024, 1025].map(
      async (bytes) => await hub.send("POST", LOOK, {}, token.padEnd(bytes))
    )
  );

  expect(answers.map(({ status }) => status)).toEqual([404, 413]);
});
