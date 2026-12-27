import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import { Effect, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";

import type { Caller } from "../src/hub/login.ts";
import { MAX_NOTICE_PLACES_BYTES } from "../src/hub/notice-place-ask.ts";
import {
  noticePlacesIn,
  PLAIN,
  tellPlaces,
  vaultOf,
} from "../src/hub/notice-places.ts";
import type { Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { sealerOf } from "../src/hub/sealed.ts";
import type { Notice } from "../src/hub/watch.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import {
  durableObject,
  eachMinute,
  ORIGIN,
  pageCookie,
} from "./support/durable-object.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { fillingSql, memorySql } from "./support/record.ts";
import { runWith } from "./support/run.ts";

const PLACES = "/api/notice-places";
const STORE_KEY = "made-up-store-key-0123456789-abcdef";
const SLACK = "https://hooks.slack.com/services/T0/B0/made-up-secret";
const NTFY = "https://ntfy.sh/made-up-topic";

const SEALED = vaultOf(sealerOf(STORE_KEY));

const HUBS = [
  ["devbox hub", machineOver, Option.some(PLAIN)],
  ["the hub on Cloudflare", workerOver, SEALED],
] as const;

const TEAM = { name: "Team chat", kinds: ["machines", "projects"] } as const;

const as = (role: Role) => ({ ...SIGNED_IN, role }) satisfies Caller;

const Place = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  service: Schema.String,
  host: Schema.String,
  kinds: Schema.Array(Schema.String),
  addedBy: Schema.String,
  addedAt: Schema.String,
  last: Schema.NullOr(
    Schema.Struct({ at: Schema.String, trouble: Schema.NullOr(Schema.String) })
  ),
});

const Listed = Schema.Struct({
  canSave: Schema.Boolean,
  places: Schema.Array(Place),
});

const Refused = Schema.Struct({ error: Schema.String });

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

const nothing = async () => {
  await Promise.resolve();
};

const broken: Sql = () => {
  throw new Error("database or disk is full");
};

describe.each(HUBS)("the places notices go, on %s", (_hub, over, vault) => {
  const playing = (sql: Sql = memorySql(), kept = vault) => {
    const posted: (readonly [url: string, body: string])[] = [];
    let answers: number | null = 200;
    let meanwhile = nothing;

    const { ask } = over({
      noticePlaces: noticePlacesIn(sql, kept),
      post: (url, { body }) =>
        Effect.promise(async () => {
          posted.push([url, body]);
          await meanwhile();

          return Option.map(Option.fromNullOr(answers), (answered) => ({
            body: "",
            status: answered,
          }));
        }),
    });

    const send = async (
      method: string,
      url: string,
      body: Schema.Json = null,
      caller: Caller = SIGNED_IN
    ) =>
      await ask(method, url, {
        caller,
        body: body === null ? "" : JSON.stringify(body),
      });

    const status = async (...asking: Parameters<typeof send>) => {
      const reply = await send(...asking);

      return reply.status;
    };

    const listed = async () => {
      const reply = await send("GET", PLACES, null, as("viewer"));

      return readJson(Listed, String(reply.body)).places;
    };

    const trouble = async () => {
      const [place] = await listed();

      return place?.last?.trouble;
    };

    const add = async (
      address = SLACK,
      wanted: {
        readonly name: string;
        readonly kinds: readonly string[];
      } = TEAM
    ) => {
      const reply = await send("POST", PLACES, { ...wanted, address });

      return {
        status: reply.status,
        text: String(reply.body),
        error:
          reply.status === 200
            ? null
            : readJson(Refused, String(reply.body)).error,
      };
    };

    return {
      add,
      ask,
      listed,
      posted,
      send,
      status,
      trouble,
      answering: (next: number | null) => {
        answers = next;
      },
      whileItTests: (next: () => Promise<void>) => {
        meanwhile = next;
      },
    };
  };

  test("one is saved once a test arrives, and its address is never given back", async () => {
    const sql = memorySql();
    const { add, listed, posted } = playing(sql);
    const { status, text } = await add();
    const places = await listed();

    expect(status).toBe(200);
    expect(posted).toEqual([
      [SLACK, expect.stringContaining('{"text":"This is a test')],
    ]);
    expect(places).toEqual([
      {
        ...TEAM,
        id: "1",
        service: "slack",
        host: "hooks.slack.com",
        addedBy: SIGNED_IN.user.login,
        addedAt: places[0]?.addedAt ?? "",
        last: { at: places[0]?.last?.at ?? "", trouble: null },
      },
    ]);
    expect(`${text}${JSON.stringify(places)}`).not.toContain("made-up-secret");
  });

  test.each([
    [404, "Slack does not take notices at this address (404)"],
    [500, "Slack answered 500"],
    [null, "Slack did not answer"],
  ])("one whose test meets %p is not saved", async (answer, words) => {
    const { add, answering, listed, posted } = playing();
    answering(answer);
    const { error, status } = await add();

    expect(status).toBe(422);
    expect(error).toContain(words);
    expect(posted).toHaveLength(1);
    expect(await listed()).toEqual([]);
  });

  test("a test of a saved one says when it no longer arrives, and when it does again", async () => {
    const { add, answering, send, trouble } = playing();
    await add();
    answering(410);
    const failed = await send("POST", `${PLACES}/1/test`);

    expect(failed.status).toBe(200);
    expect(readJson(Place, String(failed.body)).last?.trouble).toContain(
      "Make a new webhook"
    );
    expect(await trouble()).not.toBeNull();

    answering(200);
    await send("POST", `${PLACES}/1/test`);

    expect(await trouble()).toBeNull();
  });

  test("its name and kinds change with no test, and its address only with one", async () => {
    const { add, answering, listed, posted, send } = playing();
    await add();
    answering(500);

    const renamed = await send("PUT", `${PLACES}/1`, {
      name: "Nights",
      kinds: ["backups"],
    });

    const moved = await send("PUT", `${PLACES}/1`, { ...TEAM, address: NTFY });

    expect([renamed.status, moved.status]).toEqual([200, 422]);
    expect(posted.map(([url]) => url)).toEqual([SLACK, NTFY]);
    expect(await listed()).toMatchObject([
      { name: "Nights", kinds: ["backups"], service: "slack" },
    ]);

    answering(200);
    await send("PUT", `${PLACES}/1`, { ...TEAM, address: NTFY });

    expect(await listed()).toMatchObject([{ ...TEAM, service: "ntfy" }]);
  });

  test("a new address leaves the trouble of the old one behind", async () => {
    const { add, answering, send, trouble } = playing();
    await add();
    answering(410);
    await send("POST", `${PLACES}/1/test`);
    expect(await trouble()).not.toBeNull();

    answering(200);
    await send("PUT", `${PLACES}/1`, { ...TEAM, address: NTFY });

    expect(await trouble()).toBeNull();
  });

  test("a name saved before it might not be an address still shows", async () => {
    const sql = memorySql();
    const { add, listed, send } = playing(sql);
    await add();
    sql("UPDATE notice_places SET name = 'Ops/nights'");

    const kept = await send("PUT", `${PLACES}/1`, {
      ...TEAM,
      name: "Ops/nights",
    });

    expect(await listed()).toMatchObject([{ name: "Ops/nights" }]);
    expect(kept.status).toBe(400);
    expect(String(kept.body)).toContain("It is no address and holds no /");
  });

  test("two have no name in common", async () => {
    const { add, posted, status } = playing();
    await add();
    await add(NTFY, { ...TEAM, name: "Phone" });

    const third = await add(NTFY, { ...TEAM, name: "team CHAT" });

    expect(third.status).toBe(409);
    expect(
      await status("PUT", `${PLACES}/2`, {
        ...TEAM,
        address: SLACK,
        name: "Team Chat",
      })
    ).toBe(409);
    expect(posted).toHaveLength(2);
  });

  test("a removed one is gone", async () => {
    const { add, listed, send } = playing();
    await add();
    const first = await send("DELETE", `${PLACES}/1`);
    const again = await send("DELETE", `${PLACES}/1`);

    expect([first.status, again.status]).toEqual([200, 404]);
    expect(await listed()).toEqual([]);
  });

  test("the id of a removed one is not used again", async () => {
    const { add, listed, send } = playing();
    await add();
    await send("DELETE", `${PLACES}/1`);
    await add();

    expect(await listed()).toMatchObject([{ id: "2" }]);
  });

  test("only an owner adds, changes, tests or removes one", async () => {
    const { add, ask, listed, posted, send } = playing();
    await add();

    const refused = await Promise.all(
      (["viewer", "member"] as const).flatMap((role) => [
        send("POST", PLACES, { ...TEAM, address: SLACK }, as(role)),
        send("PUT", `${PLACES}/1`, TEAM, as(role)),
        send("POST", `${PLACES}/1/test`, null, as(role)),
        send("DELETE", `${PLACES}/1`, null, as(role)),
      ])
    );

    const out = await ask("GET", PLACES, { caller: SIGNED_OUT });

    expect(new Set(refused.map(({ status }) => status))).toEqual(
      new Set([403])
    );
    expect(out.status).toBe(401);
    expect(posted).toHaveLength(1);
    expect(await listed()).toHaveLength(1);
  });

  test("the record names it and holds no address", async () => {
    const { add, answering, send } = playing();
    await add();
    answering(500);
    await add(NTFY, { ...TEAM, name: "Phone" });
    await send("DELETE", `${PLACES}/1`);
    const reply = await send("GET", "/api/record");
    const text = String(reply.body);

    expect(
      readJson(Rows, text).rows.map(({ about, action, outcome }) => [
        action,
        about,
        outcome,
      ])
    ).toEqual([
      ["remove-notice-place", { place: "Team chat" }, "done"],
      [
        "add-notice-place",
        { place: "Phone", kinds: "machines,projects" },
        "failed",
      ],
      [
        "add-notice-place",
        { place: "Team chat", kinds: "machines,projects" },
        "done",
      ],
    ]);
    expect(text).not.toContain("made-up");
  });

  test.each([
    [{ ...TEAM, address: "slack" }],
    [{ ...TEAM, address: "ftp://example.com/x" }],
    [{ ...TEAM, address: "https://made-up:made-up@example.com/x" }],
    [{ ...TEAM, address: `https://example.com/${"x".repeat(2048)}` }],
    [{ ...TEAM, address: SLACK, kinds: [] }],
    [{ ...TEAM, address: SLACK, kinds: ["usage", "usage"] }],
    [{ ...TEAM, address: SLACK, kinds: ["weather"] }],
    [{ ...TEAM, address: SLACK, name: " " }],
    [{ ...TEAM, address: SLACK, name: "a\nb" }],
    [{ ...TEAM, address: SLACK, name: "\u0000Phone" }],
    [{ ...TEAM, address: SLACK, name: "Phone\u007F" }],
    [{ ...TEAM, address: SLACK, name: "x".repeat(61) }],
    [{ ...TEAM, address: SLACK, name: SLACK }],
    [{ ...TEAM, address: SLACK, name: "ntfy.sh/made-up-topic" }],
    [{ ...TEAM, address: SLACK, name: "https:ntfy.sh" }],
    [{ ...TEAM, address: SLACK, name: "https:u:p@ntfy.sh" }],
    [{ ...TEAM, address: SLACK, name: "HTTPS:" }],
    [{ ...TEAM, address: SLACK, name: "http: my box" }],
    [{ ...TEAM, address: SLACK, more: true }],
    [TEAM],
  ])("refuses %j and sends nothing", async (body) => {
    const { listed, posted, status } = playing();

    expect(await status("POST", PLACES, body)).toBe(400);
    expect(posted).toEqual([]);
    expect(await listed()).toEqual([]);
  });

  test("answers each path to its own methods, and no id it did not give", async () => {
    const { send } = playing();

    const asked = await Promise.all([
      send("PUT", PLACES),
      send("GET", `${PLACES}/1`),
      send("GET", `${PLACES}/1/test`),
      send("PUT", `${PLACES}/7`, TEAM),
      send("POST", `${PLACES}/7/test`),
      send("DELETE", `${PLACES}/x`),
      send("POST", `${PLACES}/1/more`),
    ]);

    expect(asked.map(({ status }) => status)).toEqual([
      405, 405, 405, 404, 404, 404, 404,
    ]);
  });

  test("takes twenty at most, also when more are tested at once", async () => {
    const { add, listed } = playing();

    const added = await Promise.all(
      Array.from(
        { length: 25 },
        async (_, at) => await add(SLACK, { ...TEAM, name: `Place ${at}` })
      )
    );

    const again = await add(SLACK, { ...TEAM, name: "One more" });

    expect(added.filter(({ status }) => status === 200)).toHaveLength(20);
    expect(again.error).toContain("20 places at most");
    expect(await listed()).toHaveLength(20);
  });

  test("one removed while its test is out is gone, whatever the test was for", async () => {
    const { add, listed, status, whileItTests } = playing();
    await add();
    await add(SLACK, { ...TEAM, name: "Phone" });

    whileItTests(async () => {
      await status("DELETE", `${PLACES}/1`);
    });

    expect(await status("PUT", `${PLACES}/1`, { ...TEAM, address: NTFY })).toBe(
      404
    );

    whileItTests(async () => {
      await status("DELETE", `${PLACES}/2`);
    });

    expect(await status("POST", `${PLACES}/2/test`)).toBe(404);
    expect(await listed()).toEqual([]);
  });

  test("two tests of one place at once are both answered", async () => {
    const { add, status } = playing();
    await add();

    expect(
      await Promise.all([
        status("POST", `${PLACES}/1/test`),
        status("POST", `${PLACES}/1/test`),
      ])
    ).toEqual([200, 200]);
  });

  test("says so when it cannot save", async () => {
    const { status } = playing(broken);

    expect(await status("GET", PLACES)).toBe(503);
  });
});

test("a hub says whether it can save an address, and nothing of the key", async () => {
  const saying = async (
    over: (typeof HUBS)[number][1],
    kept: typeof SEALED
  ) => {
    const { ask } = over({ noticePlaces: noticePlacesIn(memorySql(), kept) });
    const { body, status } = await ask("GET", PLACES);

    expect(status).toBe(200);
    expect(String(body)).not.toContain(STORE_KEY);
    expect(String(body)).not.toContain("HUB_STORE_KEY");

    return readJson(Listed, String(body)).canSave;
  };

  expect(await saying(machineOver, Option.some(PLAIN))).toBe(true);
  expect(await saying(workerOver, SEALED)).toBe(true);
  expect(await saying(workerOver, vaultOf(sealerOf(undefined)))).toBe(false);
  expect(await saying(workerOver, vaultOf(sealerOf("too short")))).toBe(false);
});

test("a hub on Cloudflare with no store key takes no address", async () => {
  const { ask } = workerOver({
    noticePlaces: noticePlacesIn(memorySql(), Option.none()),
  });

  const reply = await ask("POST", PLACES, {
    body: JSON.stringify({ ...TEAM, address: SLACK }),
  });

  expect(reply.status).toBe(503);
  expect(String(reply.body)).toContain("HUB_STORE_KEY");
});

const AT = "2026-11-30T12:00:00.000Z";
const NOW = Date.parse(AT);

const OFFLINE = {
  at: AT,
  from: "online",
  kind: "change",
  machine: "edge-7",
  to: "offline",
} satisfies Notice;

const UNSAVED = { at: AT, kind: "unsaved" } satisfies Notice;

type Kinds = Parameters<ReturnType<typeof noticePlacesIn>["add"]>[0]["kinds"];

const phone = (kinds: Kinds, address = NTFY) => {
  const places = noticePlacesIn(memorySql(), Option.some(PLAIN));

  places.add(
    { kinds, name: "Phone" },
    { at: NOW - 1, sealed: address, url: new URL(address) },
    { by: "user-4242", now: NOW - 1 }
  );

  return places;
};

const telling = async (
  machine: FakeMachine,
  places: ReturnType<typeof noticePlacesIn>,
  notices: readonly Notice[],
  now = NOW
) =>
  await runWith(
    machine,
    Effect.gen(function* () {
      yield* TestClock.setTime(now);
      const fiber = yield* Effect.forkChild(tellPlaces(places, notices));
      yield* TestClock.adjust("1 minute");

      return yield* Fiber.join(fiber);
    }).pipe(Effect.provide(TestClock.layer()))
  );

const lastOf = (places: ReturnType<typeof noticePlacesIn>) => {
  const { sentAt, trouble } = Option.getOrThrow(places.find("1"));

  return { sentAt, trouble };
};

describe("a notice", () => {
  test("goes to the places that want its kind, and one about the hub itself to all", async () => {
    const machine = makeMachine();
    const backups = phone(["backups"]);
    await telling(machine, phone(["machines"]), [OFFLINE]);
    await telling(machine, backups, [OFFLINE]);

    expect(machine.posts.map(({ body, url }) => [url, body])).toEqual([
      [NTFY, "edge-7 went offline"],
    ]);

    await telling(machine, backups, [UNSAVED]);

    expect(machine.posts).toHaveLength(2);
  });

  test("that arrives nowhere is tried three times and shows on its place until one arrives", async () => {
    const machine = makeMachine();
    const places = phone(["machines"]);
    machine.webhookUp = false;
    await telling(machine, places, [OFFLINE]);

    expect(machine.posts).toHaveLength(3);
    expect(lastOf(places)).toEqual({
      sentAt: NOW + 3000,
      trouble: "ntfy did not answer.",
    });

    machine.webhookUp = true;
    await telling(machine, places, [OFFLINE], NOW + 60_000);

    expect(lastOf(places)).toEqual({ sentAt: NOW + 60_000, trouble: null });
  });

  test("that is refused keeps none of the others from arriving", async () => {
    const machine = makeMachine();
    const places = phone(["machines"]);
    const back = { ...OFFLINE, from: "offline", to: "online" } satisfies Notice;

    machine.answerPost = ({ body }) => !body.includes("went offline");
    await telling(machine, places, [OFFLINE, back]);

    expect(machine.posts.map(({ body }) => body)).toContain(
      "edge-7 is back online"
    );
    expect(lastOf(places).trouble).toBe("ntfy did not answer.");
  });

  test("sent to an address since changed says nothing of the place", () => {
    const places = phone(["machines"]);
    const before = Option.getOrThrow(places.find("1"));

    places.change("1", before, {
      at: NOW + 2,
      sealed: SLACK,
      url: new URL(SLACK),
    });

    places.met(before, "the old address", NOW + 3);

    expect(lastOf(places)).toEqual({ sentAt: NOW + 2, trouble: null });
  });

  test("reaches the other places when the hub can no longer open one address", async () => {
    const machine = makeMachine();
    const sql = memorySql();
    const { seal } = Option.getOrThrow(SEALED);
    const url = new URL(NTFY);
    const by = { by: "user-4242", now: NOW - 1 };
    const kinds: Kinds = ["machines"];
    const places = noticePlacesIn(sql, SEALED);

    places.add(
      { kinds, name: "Sealed with another key" },
      { url, at: NOW - 1, sealed: "v1.a.b" },
      by
    );
    places.add(
      { kinds, name: "Phone" },
      { url, at: NOW - 1, sealed: await seal(NTFY) },
      by
    );
    await telling(machine, places, [OFFLINE]);

    expect(machine.posts).toHaveLength(1);
    expect(places.all().map(({ trouble }) => trouble)).toEqual([
      "The hub can no longer read this address. Put it in again.",
      null,
    ]);
    expect(JSON.stringify(sql("SELECT * FROM notice_places"))).not.toContain(
      "made-up-topic"
    );
  });
});

test("telling the places says when the hub could not read them", async () => {
  const broke = noticePlacesIn(broken, Option.some(PLAIN));
  const unread = await telling(makeMachine(), broke, [OFFLINE]);
  const read = await telling(makeMachine(), phone(["usage"]), [OFFLINE]);

  expect([unread.value, read.value]).toEqual([false, true]);
});

test("no more than five places are sent to at once", async () => {
  const machine = makeMachine();
  const places = noticePlacesIn(memorySql(), Option.some(PLAIN));

  for (const at of Array.from({ length: 8 }).keys()) {
    places.add(
      { kinds: ["machines"], name: `Place ${at}` },
      { at: NOW - 1, sealed: NTFY, url: new URL(NTFY) },
      { by: "user-4242", now: NOW - 1 }
    );
  }

  machine.webhookUp = false;

  const sent = await runWith(
    machine,
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(tellPlaces(places, [OFFLINE]));
      yield* TestClock.adjust("1 millis");
      const first = machine.posts.length;
      yield* TestClock.adjust("1 minute");
      yield* Fiber.join(fiber);

      return [first, machine.posts.length];
    }).pipe(Effect.provide(TestClock.layer()))
  );

  expect(sent.value).toEqual([5, 24]);
});

test("a full disk keeps a notice from none of the places", async () => {
  const machine = makeMachine();
  const { fill, sql } = fillingSql();
  const places = noticePlacesIn(sql, Option.some(PLAIN));
  const names = Array.from({ length: 8 }, (_, at) => `Place ${at}`);

  for (const name of names) {
    places.add(
      { name, kinds: ["machines"] },
      { at: NOW - 1, sealed: NTFY, url: new URL(NTFY) },
      { by: "user-4242", now: NOW - 1 }
    );
  }

  fill(true);
  const { value } = await telling(machine, places, [OFFLINE]);

  expect(value).toBe(true);
  expect(machine.posts).toHaveLength(names.length);
});

const REPORT = JSON.stringify({
  name: "edge-7",
  trusts: [],
  kind: "computer",
  vitals: {
    load: 0.12,
    memory: { used: 5, total: 16 },
    disk: { used: 61, total: 100 },
    cpu: null,
    network: null,
  },
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
} satisfies Report);

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const heard: string[] = [];

const receiver = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (asked) => {
    heard.push(`${new URL(asked.url).pathname} ${await asked.text()}`);

    return new Response("ok");
  },
});

receiver.unref();

afterAll(() => {
  void receiver.stop(true);
});

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

test("a Durable Object that slept tells the settings' webhook, then a place added on the page, that a machine went offline", async () => {
  let clock = NOW;

  const hub = durableObject(
    {
      DEVBOX_HUB_NOTIFY: `${receiver.url.origin}/settings`,
      HUB_STORE_KEY: STORE_KEY,
    },
    () => clock
  );

  const page = async (pathname: string, body: Schema.Json) => {
    const answered = await hub.send(
      "POST",
      pathname,
      { cookie, origin: ORIGIN },
      JSON.stringify(body)
    );

    return await answered.text();
  };

  await page(PLACES, { ...TEAM, address: `${receiver.url.origin}/hub` });

  const { code } = readJson(
    Code,
    await page("/api/enroll", { name: "edge-7" })
  );

  const { token } = readJson(Token, await page("/api/enroll/take", { code }));
  const { end } = await hub.dial(token);
  end?.say(REPORT);
  await hub.ring();
  hub.wake();

  await eachMinute(6, async (minute) => {
    clock = NOW + minute * 60_000;
    await hub.ring();
  });

  expect(heard).toEqual([
    "/hub This is a test from your devbox hub. Its notices come here.",
    "/settings edge-7 went offline",
    "/hub edge-7 went offline",
  ]);
});

test("a body longer than a place takes is not read", async () => {
  const answered = await durableObject().send(
    "POST",
    PLACES,
    { cookie, origin: ORIGIN },
    "x".repeat(MAX_NOTICE_PLACES_BYTES + 1)
  );

  expect(answered.status).toBe(413);
});
