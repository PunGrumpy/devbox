import { setSystemTime } from "bun:test";

import { Effect, Option, Schema } from "effect";

import type { Caller } from "../../src/hub/login.ts";
import { membersIn } from "../../src/hub/people.ts";
import type { People } from "../../src/hub/people.ts";
import { recordIn } from "../../src/hub/record.ts";
import type { Sql } from "../../src/hub/record.ts";
import { machineOver, workerOver } from "../support/devboxd.ts";
import type { AskHub } from "../support/devboxd.ts";
import { ORIGIN } from "../support/durable-object.ts";
import { fakeGitHub, githubSettings, OWNER_ID } from "../support/github.ts";
import { readJson } from "../support/json.ts";
import { databaseOver, memorySql } from "../support/record.ts";
import { signingIn } from "../support/signing-in.ts";
import {
  after,
  BEGINS,
  isIn,
  isSame,
  letIn,
  ROLES,
  signedIn,
  standing,
} from "./people-model.ts";
import type { Address, Asking, Change, Model, Named } from "./people-model.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-02T10:00:00.000Z");
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SESSION_MS = 7 * DAY_MS;
const INVITE_MS = 3 * DAY_MS;

const ACCOUNTS = [OWNER_ID, 7, 8, 9] as const;

type Account = (typeof ACCOUNTS)[number];

const has = (email: string) => ({ email, verified: true }) satisfies Address;

const claims = (email: string) =>
  ({ email, verified: false }) satisfies Address;

const ADDRESSES = [
  [has("kate.private@home.example")],
  [has("Kate.Private@Home.Example"), claims("boss@work.example")],
  [has("boss@work.example")],
  [has("boss@work.example"), has("kate.private@home.example")],
  [claims("kate.private@home.example"), claims("boss@work.example")],
  [has("x@sub.home.example"), has("x@nothome.example")],
  [has("x@home.example.evil.example"), has("x@work.example@evil.example")],
  [has("\u212Aate.private@home.example")],
  [has("7+user-7@users.noreply.github.com")],
  [],
  null,
] as const satisfies readonly (readonly Address[] | null)[];

const NAMED = [
  "user-7",
  "User-8",
  "kate.private@home.example",
  "Boss@Work.example",
  "home.example",
  "@Home.example",
  "work.example",
] as const satisfies readonly Named[];

const NOTES = ["", "made-up note about me", "two\nlines"] as const;

const WAITS = [
  MINUTE_MS,
  DAY_MS,
  INVITE_MS + MINUTE_MS,
  SESSION_MS + MINUTE_MS,
  14 * DAY_MS,
] as const;

type Step =
  | (Asking & { readonly do: "ask" })
  | {
      readonly do: "ask at once";
      readonly first: Asking;
      readonly second: Asking;
    }
  | { readonly do: "sign in"; readonly as: Account }
  | { readonly do: "invite"; readonly by: Account }
  | { readonly do: "take the invite"; readonly by: Account }
  | {
      readonly do: "change addresses";
      readonly of: Account;
      readonly to: number;
    }
  | { readonly do: "wait"; readonly ms: (typeof WAITS)[number] }
  | {
      readonly do: "fail";
      readonly after: number;
      readonly onlyWrites: boolean;
    }
  | { readonly do: "restart" };

const CHANGES: readonly [
  (random: Random) => Change,
  ...((random: Random) => Change)[],
] = [
  (random) => ({
    do: "allow",
    named: random.pick(NAMED),
    role: random.pick(ROLES),
  }),
  (random) => ({
    do: "allow",
    named: random.pick(["home.example", "work.example"]),
    role: random.pick(["viewer", "member"]),
  }),
  (random) => ({ do: "drop a row", row: random.int(3) }),
  (random) => ({ do: "open", door: random.pick(["invited", "requests"]) }),
  () => ({ do: "open", door: "requests" }),
  (random) => ({
    do: "add",
    who: random.pick(ACCOUNTS),
    role: random.pick(ROLES),
  }),
  (random) => ({
    do: "change",
    who: random.pick(ACCOUNTS),
    role: random.pick(ROLES),
  }),
  (random) => ({ do: "remove", who: random.pick(ACCOUNTS) }),
  (random) => ({
    do: "accept",
    who: random.pick(ACCOUNTS),
    role: random.pick(ROLES),
  }),
  (random) => ({ do: "refuse", who: random.pick(ACCOUNTS) }),
];

const asksToJoin = (random: Random) =>
  ({
    by: random.pick(ACCOUNTS),
    hub: random.int(2),
    change: { do: "ask to join", note: random.pick(NOTES) },
  }) satisfies Asking;

const asks = (random: Random) =>
  random.chance(0.2)
    ? asksToJoin(random)
    : ({
        by: random.chance(0.8) ? OWNER_ID : random.pick(ACCOUNTS),
        hub: random.int(2),
        change: random.pick(CHANGES)(random),
      } satisfies Asking);

const signsIn = (random: Random) =>
  ({ do: "sign in", as: random.pick(ACCOUNTS) }) satisfies Step;

const byAnOwner = (random: Random, change: Change) =>
  ({ change, do: "ask", by: OWNER_ID, hub: random.int(2) }) satisfies Step;

const ADDRESS_ROWS = [
  "home.example",
  "work.example",
  "kate.private@home.example",
  "Boss@Work.example",
] as const;

const fails = (random: Random) =>
  (random.chance(0.7)
    ? { do: "fail", after: random.int(12), onlyWrites: true }
    : { do: "fail", after: random.int(40), onlyWrites: false }) satisfies Step;

const mayFail = (random: Random) => (random.chance(0.3) ? [fails(random)] : []);

const WRITES = /^\s*(?:INSERT|UPDATE|DELETE|RELEASE)/u;

const asksAndIsAnswered = (random: Random) => {
  const who = random.pick(ACCOUNTS);

  return [
    byAnOwner(random, { do: "open", door: "requests" }),
    { do: "sign in", as: who },
    { do: "ask", ...asksToJoin(random), by: who },
    random.chance(0.3)
      ? { do: "wait", ms: random.pick(WAITS) }
      : byAnOwner(random, random.pick(CHANGES)(random)),
    ...mayFail(random),
    byAnOwner(
      random,
      random.chance(0.6)
        ? { who, do: "accept", role: random.pick(ROLES) }
        : { who, do: "refuse" }
    ),
    { do: "ask", ...asksToJoin(random), by: who },
  ] satisfies readonly Step[];
};

const comesInByARow = (random: Random) => {
  const who = random.pick(ACCOUNTS);

  return [
    byAnOwner(random, {
      do: "allow",
      named: random.pick(ADDRESS_ROWS),
      role: random.pick(["viewer", "member"]),
    }),
    { do: "sign in", as: who },
    ...mayFail(random),
    random.pick([
      byAnOwner(random, { do: "drop a row", row: random.int(2) }),
      byAnOwner(random, { who, do: "remove" }),
      byAnOwner(random, { who, do: "change", role: random.pick(ROLES) }),
      {
        do: "change addresses",
        of: who,
        to: random.int(ADDRESSES.length),
      },
    ]),
    ...mayFail(random),
    { do: "sign in", as: who },
  ] satisfies readonly Step[];
};

const KINDS: readonly [
  (random: Random) => readonly Step[],
  ...((random: Random) => readonly Step[])[],
] = [
  asksAndIsAnswered,
  comesInByARow,
  comesInByARow,
  (random) => [{ do: "ask", ...asks(random) }],
  (random) => [
    { do: "ask at once", first: asks(random), second: asks(random) },
  ],
  (random) => [
    { do: "invite", by: random.chance(0.8) ? OWNER_ID : random.pick(ACCOUNTS) },
    signsIn(random),
    { do: "take the invite", by: random.pick(ACCOUNTS) },
  ],
  (random) => [
    { do: "wait", ms: random.pick(WAITS) },
    { do: "sign in", as: OWNER_ID },
  ],
  (random) => [fails(random), { do: "ask", ...asks(random) }],
  () => [{ do: "restart" }],
];

const BEGIN_WITH = [
  [OWNER_ID, [has("owner@example.com")]],
  [7, [has("kate.private@home.example")]],
  [8, [has("boss@work.example")]],
  [9, [has("user-9@home.example")]],
] as const satisfies readonly (readonly [Account, readonly Address[]])[];

const addresses = new Map<number, readonly Address[] | null>();

const GITHUB = fakeGitHub((id) => ({
  login: `user-${id}`,
  email: "unused@example.com",
  emails: addresses.get(id) ?? null,
})).url.origin;

const Kept = {
  people: Schema.decodeUnknownSync(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        role: Schema.Literals(ROLES),
        who: Schema.NullOr(Schema.String),
      })
    )
  ),
  rows: Schema.decodeUnknownSync(
    Schema.Array(
      Schema.Struct({
        id: Schema.Number,
        kind: Schema.String,
        who: Schema.String,
        role: Schema.Literals(ROLES),
      })
    )
  ),
  requests: Schema.decodeUnknownSync(
    Schema.Array(Schema.Struct({ id: Schema.String, expires: Schema.Number }))
  ),
  away: Schema.decodeUnknownSync(
    Schema.Array(Schema.Struct({ id: Schema.String }))
  ),
  door: Schema.decodeUnknownSync(
    Schema.Array(
      Schema.Struct({ door: Schema.Literals(["invited", "requests"]) })
    )
  ),
};

const rowsOf = (sql: Sql) =>
  Kept.rows(sql("SELECT id, kind, who, role FROM allowed ORDER BY id"));

const keptIn = (sql: Sql, now: number) =>
  ({
    door: Kept.door(sql("SELECT door FROM door"))[0]?.door ?? "invited",
    people: Object.fromEntries(
      Kept.people(
        sql(`SELECT people.id, people.role, allowed.who FROM people
        LEFT JOIN came_by ON came_by.id = people.id
        LEFT JOIN allowed ON allowed.id = came_by.allowed`)
      ).map(({ id, role, who }) => [id, { role, by: who }])
    ),
    rows: rowsOf(sql).map(({ kind, role, who }) => [
      who,
      kind === "account" ? null : role,
    ]),
    requests: Object.fromEntries(
      Kept.requests(
        sql("SELECT id, expires FROM requests WHERE expires > ?", now)
      ).map(({ expires, id }) => [id, expires])
    ),
    away: Kept.away(sql("SELECT id FROM turned_away")).map(({ id }) => id),
  }) satisfies Model;

interface Session {
  readonly at: number;
  readonly cookie: string;
}

const Invited = Schema.Struct({ link: Schema.String });

interface Invite {
  readonly token: string;
  readonly maker: string;
  readonly expires: number;
}

const requestOf = (change: Change, rowIds: readonly number[]) => {
  switch (change.do) {
    case "allow": {
      return [
        "POST",
        "/api/access/allowed",
        { for: change.named, role: change.role },
      ] as const;
    }

    case "drop a row": {
      return [
        "DELETE",
        `/api/access/allowed/${rowIds[change.row] ?? 999}`,
        null,
      ] as const;
    }

    case "open": {
      return ["PUT", "/api/access", { door: change.door }] as const;
    }

    case "add": {
      return [
        "POST",
        "/api/people",
        { login: `user-${change.who}`, role: change.role },
      ] as const;
    }

    case "change": {
      return [
        "PUT",
        `/api/people/${change.who}`,
        { role: change.role },
      ] as const;
    }

    case "remove": {
      return ["DELETE", `/api/people/${change.who}`, null] as const;
    }

    case "accept": {
      return [
        "PUT",
        `/api/access/requests/${change.who}`,
        { role: change.role },
      ] as const;
    }

    case "refuse": {
      return ["DELETE", `/api/access/requests/${change.who}`, null] as const;
    }

    case "ask to join": {
      return ["POST", "/api/access/ask", { note: change.note }] as const;
    }

    default: {
      return change satisfies never;
    }
  }
};

const lookedUp = (url: string) => {
  const id = Number(url.toLowerCase().split("user-").at(-1));

  return Effect.succeed(
    Option.some({
      status: 200,
      body: JSON.stringify({ id, login: `user-${id}`, type: "User" }),
    })
  );
};

const NEVER_IN_THE_RECORD = [
  "kate.private",
  "boss@",
  "made-up note",
  "nothome",
] as const;

const CAME_AND_WENT = ["come-in", "go-out"] as const;

const settingsOf = () => ({ ...githubSettings(ORIGIN, [OWNER_ID], GITHUB) });

class World {
  readonly inner = memorySql();
  readonly sessions = new Map<number, Session>();
  readonly invites: Invite[] = [];
  invited = 0;
  model = BEGINS;
  now = START;
  failsAfter: number | null = null;
  onlyWrites = false;
  people: People;
  hubs: readonly AskHub[];
  gate: ReturnType<typeof signingIn>;

  constructor() {
    const started = this.starting();
    this.people = started.people;
    this.hubs = started.hubs;
    this.gate = started.gate;
  }

  starting() {
    const database = databaseOver((statement, ...values) => {
      if (this.onlyWrites && !WRITES.test(statement)) {
        return this.inner(statement, ...values);
      }

      if (this.failsAfter === 0) {
        this.failsAfter = null;

        throw new Error("database or disk is full");
      }

      this.failsAfter = this.failsAfter === null ? null : this.failsAfter - 1;

      return this.inner(statement, ...values);
    });

    const { people, signIn } = membersIn(database, settingsOf());

    const playing = {
      people,
      record: recordIn(database),
      request: lookedUp,
    };

    return {
      people,
      hubs: [machineOver(playing).ask, workerOver(playing).ask],
      gate: signingIn(people, signIn),
    };
  }

  isSignedIn(id: number) {
    const session = this.sessions.get(id);

    return session !== undefined && this.now - session.at < SESSION_MS;
  }

  async callerOf(id: number) {
    const cookie = this.sessions.get(id)?.cookie ?? "";

    return (
      (await this.gate.caller(cookie)) ??
      ({ kind: "signed-out" } satisfies Caller)
    );
  }

  async send(
    hub: number,
    caller: Caller,
    method: string,
    url: string,
    body: Schema.Json
  ) {
    const ask = this.hubs[hub] ?? this.hubs[0];

    if (ask === undefined) {
      throw new TypeError("no hub to ask");
    }

    return await ask(method, url, {
      caller,
      body: body === null ? "" : JSON.stringify(body),
    });
  }

  async ask({ by, change, hub }: Asking) {
    const rowIds = rowsOf(this.inner).map(({ id }) => id);
    const [method, url, body] = requestOf(change, rowIds);
    const caller = await this.callerOf(by);
    const { status } = await this.send(hub, caller, method, url, body);

    return status;
  }

  isInvited() {
    return this.invites.some(({ expires }) => expires > this.now);
  }

  settle(model: Model) {
    this.model = model;

    this.invites.splice(
      0,
      this.invites.length,
      ...this.invites.filter(
        ({ maker }) => model.people[maker]?.role === "owner"
      )
    );
  }

  cameAndWent() {
    return this.inner(
      `SELECT 1 FROM record WHERE action IN (${CAME_AND_WENT.map(() => "?").join(", ")})`,
      ...CAME_AND_WENT
    ).length;
  }
}

const REFUSED = 400;

const asked = async (world: World, asking: Asking) => {
  const isArmed = world.failsAfter !== null;
  const { model, now } = world;
  const wanted = after(model, asking, world.isSignedIn(asking.by), now);
  const status = await world.ask(asking);
  world.failsAfter = null;
  const kept = keptIn(world.inner, now);
  const isDone = isSame(kept, wanted.model, now);

  if (isArmed) {
    if (!isDone && !isSame(kept, model, now)) {
      return "left a change half done";
    }

    if (status < REFUSED && !isDone) {
      return "said it did what it did not";
    }

    world.settle(isDone ? wanted.model : model);

    return null;
  }

  world.settle(wanted.model);

  if (!isDone) {
    return `kept something else than it should after: ${asking.change.do}`;
  }

  return status === wanted.status
    ? null
    : `answered ${status} and not ${wanted.status} to: ${asking.change.do}`;
};

const askedAtOnce = async (world: World, first: Asking, second: Asking) => {
  world.failsAfter = null;
  const { model, now } = world;

  const orders = [
    [first, second],
    [second, first],
  ] as const;

  const wanted = orders.map(([a, b]) => {
    const one = after(model, a, world.isSignedIn(a.by), now);
    const two = after(one.model, b, world.isSignedIn(b.by), now, model.rows);

    return {
      model: two.model,
      done: [
        [a, one.status < REFUSED],
        [b, two.status < REFUSED],
      ] as const,
    };
  });

  const [one, two] = await Promise.all([world.ask(first), world.ask(second)]);
  const kept = keptIn(world.inner, now);

  const fits = wanted.find(
    (each) =>
      isSame(kept, each.model, now) &&
      each.done.every(
        ([asking, isDone]) =>
          (asking === first ? one : two) < REFUSED === isDone
      )
  );

  if (fits === undefined) {
    return "two at once ended as neither order of them would";
  }

  world.settle(fits.model);

  return null;
};

const signIn = async (world: World, id: number) => {
  const isArmed = world.failsAfter !== null;
  const { model, now } = world;

  const wanted = signedIn(
    model,
    String(id),
    addresses.get(id) ?? null,
    world.isInvited()
  );

  const before = world.cameAndWent();
  const { cookie } = await world.gate.signIn(id);
  world.failsAfter = null;
  const got = cookie.includes("session");
  const kept = keptIn(world.inner, now);
  const isDone = isSame(kept, wanted.model, now);

  if (got) {
    world.sessions.set(id, { cookie, at: now });
  }

  if (!isDone && !(isArmed && isSame(kept, model, now))) {
    return "a sign-in let in or took out somebody it should not have";
  }

  const settled = isDone ? wanted.model : model;
  const who = String(id);
  const was = model.people[who];
  const is = settled.people[who];

  const rows =
    was === is ? 0 : Number(was !== undefined) + Number(is !== undefined);

  world.settle(settled);

  if (world.cameAndWent() - before !== rows) {
    return "the record does not say who came in or went out by the list";
  }

  if (got && !wanted.session) {
    return "gave a session to somebody who may not have one";
  }

  return got || isArmed || !wanted.session
    ? null
    : "gave no session to somebody who may have one";
};

const invite = async (world: World, by: number) => {
  world.failsAfter = null;
  world.invited += 1;

  const { body, status } = await world.send(
    0,
    await world.callerOf(by),
    "POST",
    "/api/invites",
    { for: `guest-${world.invited}@example.com`, role: "viewer" }
  );

  const may = world.isSignedIn(by) && world.model.people[by]?.role === "owner";

  if (status < REFUSED !== may) {
    return "let somebody invite who may not, or not somebody who may";
  }

  if (may) {
    world.invites.push({
      maker: String(by),
      expires: world.now + INVITE_MS,
      token:
        readJson(Invited, String(body)).link.split("#/invite/").at(-1) ?? "",
    });
  }

  return null;
};

const takeInvite = async (world: World, by: number) => {
  world.failsAfter = null;
  const [held] = world.invites;

  if (held === undefined) {
    return null;
  }

  const who = String(by);

  const { status } = await world.send(
    1,
    await world.callerOf(by),
    "POST",
    "/api/invites/take",
    { token: held.token }
  );

  const may =
    world.isSignedIn(by) && !isIn(world.model, who) && held.expires > world.now;

  if (may) {
    world.invites.shift();
    world.settle(letIn(world.model, who, "viewer"));
  }

  if (status < REFUSED !== may) {
    return "an invite let in somebody it should not, or not somebody it should";
  }

  return isSame(keptIn(world.inner, world.now), world.model, world.now)
    ? null
    : "an invite left something else than it should";
};

const wrongCaller = async (world: World) => {
  const { model, now } = world;

  const wrong = await Promise.all(
    [...world.sessions.keys()].map(async (id) => {
      const who = String(id);
      const caller = await world.callerOf(id);
      const held = model.people[who];

      if (!world.isSignedIn(id)) {
        return caller.kind !== "signed-out";
      }

      if (held !== undefined) {
        return caller.kind !== "signed-in" || caller.role !== held.role;
      }

      return (
        caller.kind !== "guest" || caller.request !== standing(model, who, now)
      );
    })
  );

  return wrong.includes(true);
};

const look = async (world: World) => {
  if (world.failsAfter !== null) {
    return null;
  }

  const { people } = world.model;
  const roles = Object.values(people);

  if (!roles.some(({ role }) => role === "owner")) {
    return "the hub has no owner";
  }

  if (await wrongCaller(world)) {
    return "a session is somebody else than the hub holds at that moment";
  }

  const told = JSON.stringify(world.inner("SELECT * FROM record"));

  return NEVER_IN_THE_RECORD.some((secret) =>
    told.toLowerCase().includes(secret)
  )
    ? "the record holds an email in full or a note"
    : null;
};

const play = async (world: World, step: Step) => {
  switch (step.do) {
    case "ask": {
      return await asked(world, step);
    }

    case "ask at once": {
      return await askedAtOnce(world, step.first, step.second);
    }

    case "sign in": {
      return await signIn(world, step.as);
    }

    case "invite": {
      return await invite(world, step.by);
    }

    case "take the invite": {
      return await takeInvite(world, step.by);
    }

    case "change addresses": {
      addresses.set(step.of, ADDRESSES[step.to] ?? null);

      return null;
    }

    case "wait": {
      world.now += step.ms;
      setSystemTime(new Date(world.now));

      return null;
    }

    case "fail": {
      world.failsAfter = step.after;
      world.onlyWrites = step.onlyWrites;

      return null;
    }

    case "restart": {
      world.failsAfter = null;
      Object.assign(world, world.starting());

      return isSame(keptIn(world.inner, world.now), world.model, world.now)
        ? null
        : "a restart changed who may come in";
    }

    default: {
      return step satisfies never;
    }
  }
};

const playAll = async (steps: readonly Step[]) => {
  setSystemTime(new Date(START));
  addresses.clear();

  for (const [id, owned] of BEGIN_WITH) {
    addresses.set(id, owned);
  }

  try {
    const world = new World();

    return await firstBroken(
      steps,
      async (step) => (await play(world, step)) ?? (await look(world))
    );
  } finally {
    setSystemTime();
  }
};

let last: Promise<string | null> = Promise.resolve(null);

/**
 * Who is in is what the owners last said, and nobody else: by hand, by a row of the allow list, by an
 * answer to a request, or by an invite. A row for an email or a domain lets in only an account that
 * GitHub says owns such an address, and whoever is in by it goes with it. A no holds until an owner
 * names the account or an invite is taken. Two who ask at once end as one after the other would, and
 * a write that fails leaves what was. Each session is, at each request, what the hub holds then. The
 * record says who came in and went out, and holds no email in full and no note. Both forms of the
 * hub are asked. One sequence plays at a time, because each sets the clock.
 */
export const people: Search<Step> = {
  steps: (random) => [
    { do: "sign in", as: OWNER_ID },
    ...Array.from({ length: 3 + random.int(8) }, () =>
      random.pick(KINDS)(random)
    ).flat(),
  ],

  broken: async (steps) => {
    const before = last;
    const { promise, resolve } = Promise.withResolvers<null>();
    last = promise;
    await before;

    try {
      return await playAll(steps);
    } finally {
      resolve(null);
    }
  },
};
