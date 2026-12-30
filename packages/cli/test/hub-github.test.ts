import {
  beforeAll,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test,
} from "bun:test";
import { createHmac } from "node:crypto";
import path from "node:path";

import { Option, Result, Schema } from "effect";

import { route as edgeRoute } from "../src/hub/api.ts";
import type { Routed } from "../src/hub/api.ts";
import { enroll } from "../src/hub/enroll.ts";
import {
  CALLBACK_PATH,
  githubSignInOf,
  SIGN_IN_PATH,
} from "../src/hub/github.ts";
import type { GitHubSettings } from "../src/hub/github.ts";
import { route } from "../src/hub/hub.ts";
import type { HubSnapshot, Reply } from "../src/hub/hub.ts";
import type { Received } from "../src/hub/login.ts";
import { emptyMonth } from "../src/hub/month.ts";
import { membersIn } from "../src/hub/people.ts";
import type { Sql } from "../src/hub/record.ts";
import {
  CLIENT_ID,
  CLIENT_SECRET,
  fakeGitHub,
  gateWith,
  githubSettings,
  OWNER_ID,
  SIGN_IN_SECRETS,
  STRANGER_ID,
  walkSignIn,
  Started,
} from "./support/github.ts";
import type { Send } from "./support/github.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { databaseOver, memorySql } from "./support/record.ts";
import { NOTHING_SET } from "./support/settings.ts";

const ORIGIN = "https://hub.example.com";
const NOW = Date.parse("2026-12-05T12:00:00.000Z");

const SETTINGS = githubSettings(`${ORIGIN}/`, [17, OWNER_ID]);

const SNAPSHOT: HubSnapshot = {
  generatedAt: "2026-12-05T12:00:00.000Z",
  tailscale: true,
  machines: [],
  history: {
    sampleSeconds: 60,
    startedAt: "2026-12-05T12:00:00.000Z",
    states: {},
    latency: {},
    vitals: {},
  },
  latest: { t3: null, t3os: null },
  looping: {},
  backupTroubles: {},
  projectTroubles: {},
  outages: [],
  watched: {},
  key: "made-up-public-key",
  tunnels: [],
  cloudflare: null,
};

type Gate = ReturnType<typeof gateWith>;

const READY = gateWith(SETTINGS);
const NOT_SET_UP = gateWith({});

const request = (
  method: string,
  url: string,
  headers: Received["headers"] = {},
  body: string | null = ""
) =>
  ({
    method,
    url,
    body,
    headers: { host: "hub.example.com", ...headers },
  }) satisfies Received;

const hubAnswer = async (gate: Gate, sent: Received) => {
  const gated = await gate(sent);

  if (gated instanceof Response) {
    return gated;
  }

  const routed = route(
    gated,
    {
      snapshot: SNAPSHOT,
      now: NOW,
      month: emptyMonth(NOW),
      skillLists: memoryKv(),
      settings: NOTHING_SET,
    },
    () => {}
  );

  if (!("status" in routed)) {
    throw new Error("asked a machine instead of replying");
  }

  return routed;
};

const textOf = async (answer: Reply | Response) =>
  answer instanceof Response ? await answer.text() : String(answer.body);

const headerOf = (answer: Reply | Response, name: string) =>
  answer instanceof Response
    ? (answer.headers.get(name) ?? undefined)
    : answer.headers[name];

const through = (gate: Gate) => {
  const send: Send = async (method, pathname, headers, body) => {
    const answer = await gate(request(method, pathname, headers, body));

    if (!(answer instanceof Response)) {
      throw new TypeError(`the hub routed ${method} ${pathname}`);
    }

    return answer;
  };

  return send;
};

const signInAs = async (gate: Gate, id: number) =>
  await walkSignIn(through(gate), ORIGIN, id);

const User = Schema.Struct({
  id: Schema.String,
  login: Schema.String,
  name: Schema.String,
  image: Schema.NullOr(Schema.String),
});

const SignInWay = Schema.Struct({
  signIn: Schema.Literals(["ready", "not-set-up"]),
  user: Schema.NullOr(User),
});

const wayOf = async (gate: Gate, cookie?: string) =>
  readJson(
    SignInWay,
    await textOf(
      await hubAnswer(
        gate,
        request("GET", "/api/login", cookie === undefined ? {} : { cookie })
      )
    )
  );

const machines = async (gate: Gate, headers: Received["headers"]) =>
  await hubAnswer(gate, request("GET", "/api/machines", headers));

const statusOf = async (gate: Gate, headers: Received["headers"]) => {
  const answer = await machines(gate, headers);

  return answer.status;
};

const userOf = async (gate: Gate, cookie: string) => {
  const way = await wayOf(gate, cookie);

  return way.user;
};

const errorOf = async (answer: Reply | Response) =>
  readJson(Schema.Struct({ error: Schema.String }), await textOf(answer)).error;

const saidIn = async (answer: Reply | Response) =>
  answer instanceof Response
    ? `${[...answer.headers].join("\n")}\n${await answer.clone().text()}`
    : `${JSON.stringify(answer.headers)}\n${String(answer.body)}`;

const signInsInProduction = async () => {
  const run = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "support/many-sign-ins.ts")],
    { env: { ...process.env, NODE_ENV: "production" }, stderr: "pipe" }
  );

  const out = await new Response(run.stdout).text();

  return { code: await run.exited, out };
};

describe("signing in with GitHub", () => {
  let production: Awaited<ReturnType<typeof signInsInProduction>>;

  beforeAll(async () => {
    production = await signInsInProduction();
  });

  test("an allowlisted id gets a session the page reads machines with", async () => {
    const { returned, cookie } = await signInAs(READY, OWNER_ID);

    expect(returned.status).toBe(302);
    expect(returned.headers.get("location")).toBe("/");
    expect(await statusOf(READY, { cookie })).toBe(200);
    expect(await wayOf(READY, cookie)).toEqual({
      signIn: "ready",
      user: {
        id: String(OWNER_ID),
        login: `user-${OWNER_ID}`,
        name: "Made Up",
        image: "https://example.com/avatar.png",
      },
    });
  });

  test("the session cookies are HttpOnly, Secure and SameSite=Strict", async () => {
    const { returned } = await signInAs(READY, OWNER_ID);

    const set = returned.headers
      .getSetCookie()
      .filter((line) => !line.includes("Max-Age=0"));

    expect(set.length).toBeGreaterThan(0);

    for (const line of set) {
      expect(line).toContain("HttpOnly");
      expect(line).toContain("Secure");
      expect(line).toContain("SameSite=Strict");
    }
  });

  test("only the OAuth state cookie is Lax, so it comes back from GitHub's site", async () => {
    const { started } = await signInAs(READY, OWNER_ID);
    const [state] = started.headers.getSetCookie();

    expect(state).toContain("oauth_state=");
    expect(state).toContain("HttpOnly");
    expect(state).toContain("SameSite=Lax");
  });

  test("GitHub is asked with a challenge, so a code someone else reads is worth nothing", async () => {
    const { started } = await signInAs(READY, OWNER_ID);
    const { url } = readJson(Started, await textOf(started));
    const { searchParams } = new URL(url);

    expect(searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/u);
    expect(searchParams.get("code_challenge_method")).toBe("S256");
  });

  test("the session outlives a restart of the hub", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);

    expect(await statusOf(gateWith(SETTINGS), { cookie })).toBe(200);
  });

  test("an account not on the list is refused and gets no session", async () => {
    const { returned, cookie } = await signInAs(READY, STRANGER_ID);

    expect(returned.status).toBe(302);
    const location = new URL(returned.headers.get("location") ?? "", ORIGIN);
    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("error")).toBe("not_allowed");
    expect(cookie).not.toContain("session");
    expect(await statusOf(READY, { cookie })).toBe(401);
    expect(await userOf(READY, cookie)).toBeNull();
  });

  test("a GitHub that answers with a page instead of JSON sends the browser back with why, and no session", async () => {
    const github = fakeGitHub(() => null);

    const { returned, cookie } = await signInAs(
      gateWith(githubSettings(ORIGIN, [OWNER_ID], github.url.origin)),
      OWNER_ID
    );

    expect(returned.status).toBe(302);
    expect(returned.headers.get("location")).toBe(
      "/?error=unable_to_get_user_info"
    );
    expect(cookie).not.toContain("session");
  });

  test("a hub that has an owner needs no setting to name one", async () => {
    const sql = memorySql();
    const { cookie } = await signInAs(gateWith(SETTINGS, sql), OWNER_ID);
    const { HUB_GITHUB_USERS: _, ...unnamed } = SETTINGS;

    expect(await statusOf(gateWith(unnamed, sql), { cookie })).toBe(200);
    expect(await wayOf(gateWith(unnamed))).toEqual({
      signIn: "not-set-up",
      user: null,
    });
  });

  test("a session is no session on a hub that signs in with another GitHub", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);
    const elsewhere = "https://github.example.com";
    const moved = githubSettings(ORIGIN, [OWNER_ID], elsewhere);

    expect(await statusOf(READY, { cookie })).toBe(200);
    expect(await statusOf(gateWith(moved), { cookie })).toBe(401);
  });

  test("a new client secret ends every session made with the old one", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);

    const rotated = gateWith({
      ...SETTINGS,
      GITHUB_CLIENT_SECRET: "another-made-up-client-secret-0123",
    });

    expect(await statusOf(rotated, { cookie })).toBe(401);
    expect(await statusOf(gateWith(SETTINGS), { cookie })).toBe(200);
  });

  test("signing out clears the session", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);

    const out = await hubAnswer(
      READY,
      request("POST", "/api/logout", { cookie, origin: ORIGIN })
    );

    expect(out).toBeInstanceOf(Response);

    const cleared =
      out instanceof Response ? out.headers.getSetCookie().join("\n") : "";

    expect(out.status).toBe(200);
    expect(cleared).toContain("session_token=; Max-Age=0");
    expect(cleared).toContain("session_data=; Max-Age=0");
  });

  test("a sign-in from a page on another site is refused", async () => {
    const answer = await hubAnswer(
      READY,
      request(
        "POST",
        SIGN_IN_PATH,
        {
          origin: "https://evil.example.com",
          "content-type": "application/json",
        },
        JSON.stringify({ provider: "github", callbackURL: "/" })
      )
    );

    expect(answer.status).toBe(403);
  });

  test("a sign-in that asks to land on another site is refused", async () => {
    const answer = await hubAnswer(
      READY,
      request(
        "POST",
        SIGN_IN_PATH,
        { origin: ORIGIN, "content-type": "application/json" },
        JSON.stringify({
          provider: "github",
          callbackURL: "https://evil.example.com/",
        })
      )
    );

    expect(answer.status).toBe(403);
  });

  test("a sign-out from a page on another site is refused, and the session stays", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);

    const out = await hubAnswer(
      READY,
      request("POST", "/api/logout", {
        cookie,
        origin: "https://evil.example.com",
      })
    );

    expect(out.status).toBe(403);
    expect(await statusOf(READY, { cookie })).toBe(200);
  });

  test("a session lasts 7 days and no longer", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);
    const signedInAt = Date.now();
    const day = 24 * 60 * 60 * 1000;

    try {
      setSystemTime(new Date(signedInAt + 7 * day - 60_000));
      expect(await statusOf(READY, { cookie })).toBe(200);

      setSystemTime(new Date(signedInAt + 7 * day + 60_000));
      expect(await statusOf(READY, { cookie })).toBe(401);
    } finally {
      setSystemTime();
    }
  });

  test("a copy of the session's token alone does not keep it alive past its 7 days", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);
    const signedInAt = Date.now();
    const day = 24 * 60 * 60 * 1000;

    const token = cookie
      .split("; ")
      .filter((each) => each.includes("session_token"))
      .join("; ");

    try {
      setSystemTime(new Date(signedInAt + 5 * day));
      expect(await statusOf(READY, { cookie: token })).toBe(200);

      setSystemTime(new Date(signedInAt + 8 * day));
      expect(await statusOf(READY, { cookie: token })).toBe(401);
      expect(await statusOf(READY, { cookie })).toBe(401);
    } finally {
      setSystemTime();
    }
  });

  test("two accounts with one email are each signed in as themselves", async () => {
    const github = fakeGitHub((id) => ({
      login: `user-${id}`,
      email: "shared@example.com",
    }));

    const gate = gateWith(
      githubSettings(ORIGIN, [17, OWNER_ID], github.url.origin)
    );

    const first = await signInAs(gate, 17);
    const second = await signInAs(gate, OWNER_ID);

    expect(await userOf(gate, first.cookie)).toMatchObject({ id: "17" });
    expect(await userOf(gate, second.cookie)).toMatchObject({
      id: String(OWNER_ID),
    });
  });

  test("an account that changed its login since is shown by its new one", async () => {
    let login = "mona";

    const github = fakeGitHub((id) => ({
      login,
      email: `user-${id}@example.com`,
    }));

    const gate = gateWith(
      githubSettings(ORIGIN, [OWNER_ID], github.url.origin)
    );

    await signInAs(gate, OWNER_ID);
    login = "lisa";
    const { cookie } = await signInAs(gate, OWNER_ID);

    expect(await userOf(gate, cookie)).toMatchObject({
      id: String(OWNER_ID),
      login: "lisa",
    });
  });

  test("a hub run with NODE_ENV=production keeps no shared count of sign-ins that locks people out", () => {
    expect(production.code).toBe(0);

    const statuses = readJson(Schema.Array(Schema.Number), production.out);

    expect(statuses).toHaveLength(8);
    expect(new Set(statuses)).toEqual(new Set([200]));
  });

  test("Better Auth answers only the sign-in and its callback", async () => {
    const answer = await hubAnswer(
      READY,
      request("POST", "/api/auth/update-user", { origin: ORIGIN }, "{}")
    );

    expect(answer.status).toBe(404);
  });
});

describe("what sign-in never shows", () => {
  test("the client secret, the session key and the access token are in no reply and no log", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (level) => spyOn(console, level)
    );

    const said: string[] = [];
    const logged: unknown[] = [];

    try {
      const gate = gateWith(SETTINGS);
      const allowed = await signInAs(gate, OWNER_ID);
      const refused = await signInAs(gate, STRANGER_ID);
      const { cookie } = allowed;

      said.push(
        await saidIn(allowed.started),
        await saidIn(allowed.returned),
        await saidIn(refused.started),
        await saidIn(refused.returned),
        await saidIn(await machines(gate, { cookie })),
        await saidIn(
          await hubAnswer(gate, request("GET", "/api/login", { cookie }))
        ),
        await saidIn(
          await hubAnswer(
            gate,
            request("POST", "/api/logout", { cookie, origin: ORIGIN })
          )
        )
      );
    } finally {
      for (const spy of spies) {
        logged.push(...spy.mock.calls);
        spy.mockRestore();
      }
    }

    const all = `${said.join("\n")}\n${JSON.stringify(logged)}`;

    expect(all).toContain(CLIENT_ID);

    for (const secret of SIGN_IN_SECRETS) {
      expect(all).not.toContain(secret);
    }
  });
});

describe("no way in but a GitHub session", () => {
  const OLD_TOKEN = "made-up-login-token-0123456789abcdefghijklm";

  const oldCookie = `devbox_hub=${Math.floor(NOW / 1000) + 3600}.${createHmac(
    "sha256",
    OLD_TOKEN
  )
    .update(String(Math.floor(NOW / 1000) + 3600))
    .digest("base64url")}`;

  for (const [state, gate] of [
    ["ready", READY],
    ["not set up", NOT_SET_UP],
  ] as const) {
    test(`a bearer, whatever it holds, reaches no human route on a hub that is ${state}`, async () => {
      const statuses = await Promise.all(
        [OLD_TOKEN, "x", ...SIGN_IN_SECRETS].map(
          async (bearer) =>
            await statusOf(gate, { authorization: `Bearer ${bearer}` })
        )
      );

      expect(statuses).toEqual(statuses.map(() => 401));
    });

    test(`the old devbox_hub cookie reaches no human route on a hub that is ${state}`, async () => {
      expect(await statusOf(gate, { cookie: oldCookie })).toBe(401);
    });

    test(`only GET answers at /api/login on a hub that is ${state}, so a token signs nobody in: 405`, async () => {
      const answers = await Promise.all(
        ["POST", "PUT", "DELETE"].map(
          async (method) =>
            await hubAnswer(
              gate,
              request(
                method,
                "/api/login",
                {},
                JSON.stringify({ token: OLD_TOKEN })
              )
            )
        )
      );

      for (const answer of answers) {
        expect(answer.status).toBe(405);
        expect(headerOf(answer, "allow")).toBe("GET");
        expect(headerOf(answer, "set-cookie")).toBeUndefined();
      }
    });
  }
});

describe("a human route with no signed-in caller: 401", () => {
  test("says to sign in with GitHub when the hub is ready, and asks for no bearer", async () => {
    const answer = await machines(READY, {});

    expect(answer.status).toBe(401);
    expect(await errorOf(answer)).toBe("Sign in with GitHub.");
    expect(headerOf(answer, "www-authenticate")).toBeUndefined();
  });

  test("says GitHub sign-in is not set up when it is not, and asks for no bearer", async () => {
    const answer = await machines(NOT_SET_UP, {});

    expect(answer.status).toBe(401);
    expect(await errorOf(answer)).toBe(
      "GitHub sign-in is not set up on this hub."
    );
    expect(headerOf(answer, "www-authenticate")).toBeUndefined();
  });
});

describe("GET /api/login, which needs no login", () => {
  test("on a ready hub: ready, and no user while signed out", async () => {
    expect(await wayOf(READY)).toEqual({ signIn: "ready", user: null });
  });

  test("on a hub with no settings: not set up, and no user", async () => {
    expect(await wayOf(NOT_SET_UP)).toEqual({
      signIn: "not-set-up",
      user: null,
    });
  });
});

describe("a hub with no GitHub sign-in settings", () => {
  test("answers the sign-in and its callback with 503, saying sign-in is not set up", async () => {
    const answers = await Promise.all(
      [
        request(
          "POST",
          SIGN_IN_PATH,
          { origin: ORIGIN, "content-type": "application/json" },
          JSON.stringify({ provider: "github", callbackURL: "/" })
        ),
        request("GET", `${CALLBACK_PATH}?code=made-up-code-4242&state=x`),
      ].map(async (sent) => await hubAnswer(NOT_SET_UP, sent))
    );

    const said = await Promise.all(answers.map(errorOf));

    expect(answers.map((answer) => answer.status)).toEqual([503, 503]);
    expect(said).toEqual([
      "GitHub sign-in is not set up on this hub.",
      "GitHub sign-in is not set up on this hub.",
    ]);
  });

  test("still refuses a sign-in from a page on another site first", async () => {
    const answer = await hubAnswer(
      NOT_SET_UP,
      request(
        "POST",
        SIGN_IN_PATH,
        { origin: "https://evil.example.com" },
        JSON.stringify({ provider: "github", callbackURL: "/" })
      )
    );

    expect(answer.status).toBe(403);
  });

  test("has nothing else under /api/auth/", async () => {
    const answer = await hubAnswer(
      NOT_SET_UP,
      request("POST", "/api/auth/update-user", { origin: ORIGIN }, "{}")
    );

    expect(answer.status).toBe(404);
  });

  test("still serves the page's files", async () => {
    const gated = await NOT_SET_UP(request("GET", "/"));

    expect(gated).not.toBeInstanceOf(Response);
  });
});

const troubleOf = (settings: GitHubSettings, sql: Sql = memorySql()) =>
  Option.getOrNull(membersIn(databaseOver(sql), settings).trouble);

const failureOf = (settings: GitHubSettings) => {
  const signIn = githubSignInOf(settings);

  return Result.isFailure(signIn) ? signIn.failure : undefined;
};

const without = (...names: readonly string[]) =>
  Object.fromEntries(
    Object.entries(SETTINGS).filter(([name]) => !names.includes(name))
  ) satisfies GitHubSettings;

const hostsOf = (web: string, api: string) => {
  const signIn = githubSignInOf({
    ...SETTINGS,
    HUB_GITHUB_URL: web,
    HUB_GITHUB_API_URL: api,
  });

  return Result.isSuccess(signIn) ? signIn.success.hosts : undefined;
};

describe("GitHub settings", () => {
  test("are set up with all four valid, and talk to github.com without the two others", () => {
    const signIn = githubSignInOf(
      without("HUB_GITHUB_URL", "HUB_GITHUB_API_URL")
    );

    expect(
      Result.isSuccess(signIn) && {
        hosts: signIn.success.hosts,
      }
    ).toEqual({
      hosts: { web: "https://github.com", api: "https://api.github.com" },
    });
  });

  test("a hub with no owner says why nobody can sign in, and one with an owner says nothing", () => {
    for (const settings of [
      without("HUB_GITHUB_USERS"),
      { ...SETTINGS, HUB_GITHUB_USERS: "" },
      { ...SETTINGS, HUB_GITHUB_USERS: " , " },
      { ...SETTINGS, HUB_GITHUB_USERS: "octocat" },
      { ...SETTINGS, HUB_GITHUB_USERS: `${OWNER_ID}, octocat` },
    ]) {
      const why = troubleOf(settings);

      expect(why).toStartWith(
        "Nobody can sign in to the hub page until GitHub sign-in is set up:"
      );
      expect(why).toContain("HUB_GITHUB_USERS");
    }

    const sql = memorySql();

    expect(troubleOf(SETTINGS, sql)).toBeNull();
    expect(troubleOf(without("HUB_GITHUB_USERS"), sql)).toBeNull();
  });

  test("ids it cannot read shut nobody out of a hub that has an owner", () => {
    const sql = memorySql();
    const wrong = { ...SETTINGS, HUB_GITHUB_USERS: "octocat" };
    membersIn(databaseOver(sql), SETTINGS);

    expect(troubleOf(wrong, sql)).toBe(
      "HUB_GITHUB_USERS takes numeric GitHub user ids, separated by commas, so the hub made nobody in it an owner"
    );
    expect(membersIn(databaseOver(sql), wrong).people.isOwned()).toEqual(
      Option.some(true)
    );
  });

  test("a hub that cannot read who may use it says so at its start", () => {
    const why = troubleOf(SETTINGS, () => {
      throw new Error("unable to open database file");
    });

    expect(why).toContain("could not read who may use it");
  });

  test("each missing setting means nobody can sign in, and the reason never holds the secret", () => {
    for (const settings of [
      { ...SETTINGS, GITHUB_CLIENT_ID: "" },
      { ...SETTINGS, GITHUB_CLIENT_SECRET: "" },
      { ...SETTINGS, HUB_URL: "hub.example.com" },
      without("GITHUB_CLIENT_ID"),
      without("GITHUB_CLIENT_SECRET"),
      without("HUB_URL"),
    ]) {
      const why = failureOf(settings);

      expect(why).toStartWith(
        "Nobody can sign in to the hub page until GitHub sign-in is set up:"
      );
      expect(why).not.toContain(CLIENT_SECRET);
      expect(troubleOf(settings)).toBe(why ?? null);
    }
  });

  test("HUB_GITHUB_URL and HUB_GITHUB_API_URL come together or not at all", () => {
    expect(failureOf(without("HUB_GITHUB_API_URL"))).toContain(
      "set both HUB_GITHUB_URL and HUB_GITHUB_API_URL, or neither"
    );
    expect(failureOf({ ...SETTINGS, HUB_GITHUB_URL: " " })).toContain(
      "set both HUB_GITHUB_URL and HUB_GITHUB_API_URL, or neither"
    );
  });

  test("a GitHub address takes https, or http only to localhost or 127.0.0.1", () => {
    expect(
      hostsOf(
        "https://github.example.com/",
        "https://github.example.com/api/v3/"
      )
    ).toEqual({
      web: "https://github.example.com",
      api: "https://github.example.com/api/v3",
    });
    expect(hostsOf("http://localhost:8000", "http://127.0.0.1:8000")).toEqual({
      web: "http://localhost:8000",
      api: "http://127.0.0.1:8000",
    });

    for (const [web, api] of [
      ["http://github.example.com", "https://api.github.example.com"],
      ["https://github.example.com", "http://api.github.example.com"],
      ["http://tailscale-ip-21:8000", "http://127.0.0.1:8000"],
      ["ftp://github.example.com", "https://api.github.example.com"],
      ["github.example.com", "https://api.github.example.com"],
    ]) {
      expect(hostsOf(web ?? "", api ?? "")).toBeUndefined();
    }
  });
});

const edgeHubWith = (kv = memoryKv()) => ({
  kv,
  signer: null,
  sealed: false,
  saved: { tunnels: {}, cloudflare: null },
  settings: NOTHING_SET,
  attachments: () => [],
  now: NOW,
});

const edgeAnswer = async (gate: Gate, sent: Received, hub = edgeHubWith()) => {
  const gated = await gate(sent);

  if (gated instanceof Response) {
    return gated.status;
  }

  const routed: Routed = edgeRoute(gated, hub);

  return "status" in routed ? routed.status : routed;
};

describe("the hub on Cloudflare", () => {
  test("takes the same GitHub session through the same gate, and no bearer", async () => {
    const { cookie } = await signInAs(READY, OWNER_ID);
    const url = `${ORIGIN}/api/machines`;

    expect(await edgeAnswer(READY, request("GET", url, { cookie }))).toBe(200);
    expect(await edgeAnswer(READY, request("GET", url))).toBe(401);
    expect(
      await edgeAnswer(
        READY,
        request("GET", url, {
          authorization: "Bearer made-up-login-token-0123456789abcdefghijklm",
        })
      )
    ).toBe(401);
  });

  test("with no sign-in settings, still takes a join code and a spoke's socket", async () => {
    const kv = memoryKv();
    const hub = edgeHubWith(kv);
    const { code } = enroll(kv, "edge-7", NOW);

    expect(
      await edgeAnswer(
        NOT_SET_UP,
        request("GET", "/api/machines", { cookie: "x=1" }),
        hub
      )
    ).toBe(401);

    const taken = await NOT_SET_UP(
      request("POST", "/api/enroll/take", {}, JSON.stringify({ code }))
    );

    if (taken instanceof Response) {
      throw new TypeError("the gate answered a join code");
    }

    const joined = edgeRoute(taken, hub);

    if (!("status" in joined)) {
      throw new Error("a join code opened a socket");
    }

    expect(joined.status).toBe(200);

    const { token } = readJson(
      Schema.Struct({ token: Schema.String }),
      String(joined.body)
    );

    expect(
      await edgeAnswer(
        NOT_SET_UP,
        request("GET", "/api/spoke", {
          upgrade: "websocket",
          authorization: `Bearer ${token}`,
        }),
        hub
      )
    ).toEqual({ accept: "edge-7" });
  });
});
