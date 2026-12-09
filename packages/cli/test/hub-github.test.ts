import { afterAll, describe, expect, test } from "bun:test";

import { Option, Result, Schema } from "effect";

import { route as edgeRoute } from "../src/hub/api.ts";
import type { Routed } from "../src/hub/api.ts";
import {
  CALLBACK_PATH,
  gateOf,
  githubSignInOf,
  SIGN_IN_PATH,
} from "../src/hub/github.ts";
import type { GitHubSettings } from "../src/hub/github.ts";
import { route } from "../src/hub/hub.ts";
import type { HubRequest, HubSnapshot, Reply } from "../src/hub/hub.ts";
import { emptyMonth } from "../src/hub/month.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";

const TOKEN = "made-up-hub-token-0123456789abcdefghijklmnop";
const CLIENT_ID = "made-up-client-id";
const CLIENT_SECRET = "made-up-client-secret-0123456789";
const ORIGIN = "https://hub.example.com";
const NOW = Date.parse("2026-12-05T12:00:00.000Z");
const ALLOWED = 4242;
const STRANGER = 9999;

const SETTINGS = {
  HUB_GITHUB_USERS: `17, ${ALLOWED}`,
  GITHUB_CLIENT_ID: CLIENT_ID,
  GITHUB_CLIENT_SECRET: CLIENT_SECRET,
  HUB_URL: `${ORIGIN}/`,
} satisfies GitHubSettings;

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
  latest: { t3: null },
  looping: {},
  outages: [],
  watched: {},
  key: "made-up-public-key",
  cloudflare: null,
};

let signedIn = ALLOWED;

const fakeGitHub = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (asked) => {
    const { pathname } = new URL(asked.url);

    if (pathname === "/login/oauth/access_token") {
      const form = new URLSearchParams(await asked.text());

      return form.get("client_id") === CLIENT_ID &&
        form.get("code") === "made-up-code"
        ? Response.json({
            access_token: "made-up-access-token",
            token_type: "bearer",
            scope: "read:user,user:email",
          })
        : Response.json({ error: "bad_verification_code" });
    }

    if (asked.headers.get("authorization") !== "Bearer made-up-access-token") {
      return new Response(null, { status: 401 });
    }

    if (pathname === "/user") {
      return Response.json({
        id: signedIn,
        login: `user-${signedIn}`,
        name: "Made Up",
        email: null,
        avatar_url: "https://example.com/avatar.png",
      });
    }

    return pathname === "/user/emails"
      ? Response.json([
          {
            email: `user-${signedIn}@example.com`,
            primary: true,
            verified: true,
          },
        ])
      : new Response(null, { status: 404 });
  },
});

const HOSTS = {
  web: fakeGitHub.url.origin,
  api: fakeGitHub.url.origin,
};

afterAll(async () => {
  await fakeGitHub.stop(true);
});

const gateWith = (settings: GitHubSettings, token = TOKEN) => {
  const signIn = githubSignInOf(settings);

  if (Result.isFailure(signIn)) {
    throw new Error(signIn.failure);
  }

  return gateOf(signIn.success, token, HOSTS);
};

const request = (
  method: string,
  url: string,
  headers: HubRequest["headers"] = {},
  body: string | null = ""
) =>
  ({
    method,
    url,
    body,
    headers: { host: "hub.example.com", ...headers },
  }) satisfies HubRequest;

type Gate = ReturnType<typeof gateOf>;

const hubAnswer = async (gate: Gate, sent: HubRequest) => {
  const gated = await gate(sent);

  if (gated instanceof Response) {
    return gated;
  }

  const routed = route(
    gated,
    { snapshot: SNAPSHOT, token: TOKEN, now: NOW, month: emptyMonth(NOW) },
    () => {}
  );

  if (!("status" in routed)) {
    throw new Error("asked a machine instead of replying");
  }

  return routed;
};

const statusOf = (answer: Reply | Response) => answer.status;

const textOf = async (answer: Reply | Response) =>
  answer instanceof Response ? await answer.text() : String(answer.body);

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((line) => !line.includes("Max-Age=0"))
    .map((line) => line.split(";")[0] ?? "")
    .join("; ");

const Started = Schema.Struct({ url: Schema.String, redirect: Schema.Boolean });

const startSignIn = async (gate: Gate) => {
  const started = await gate(
    request(
      "POST",
      SIGN_IN_PATH,
      { origin: ORIGIN, "content-type": "application/json" },
      JSON.stringify({ provider: "github", callbackURL: "/" })
    )
  );

  if (!(started instanceof Response)) {
    throw new TypeError("the hub routed GitHub's sign-in");
  }

  return started;
};

const signInAs = async (gate: Gate, id: number) => {
  signedIn = id;
  const started = await startSignIn(gate);
  const { url } = readJson(Started, await started.text());
  const state = new URL(url).searchParams.get("state") ?? "";

  const back = await gate(
    request(
      "GET",
      `${CALLBACK_PATH}?code=made-up-code&state=${state}`,
      { cookie: cookiesOf(started) },
      ""
    )
  );

  if (!(back instanceof Response)) {
    throw new TypeError("the hub routed GitHub's callback");
  }

  return back;
};

const SignInWay = Schema.Struct({
  github: Schema.Boolean,
  user: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      login: Schema.String,
      name: Schema.String,
      image: Schema.NullOr(Schema.String),
    })
  ),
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

const machines = async (gate: Gate, headers: HubRequest["headers"]) =>
  statusOf(await hubAnswer(gate, request("GET", "/api/machines", headers)));

describe("signing in with GitHub", () => {
  test("an allowlisted id gets a session the page reads machines with", async () => {
    const gate = gateWith(SETTINGS);
    const back = await signInAs(gate, ALLOWED);

    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toBe("/");
    const cookie = cookiesOf(back);
    expect(await machines(gate, { cookie })).toBe(200);
    expect(await wayOf(gate, cookie)).toEqual({
      github: true,
      user: {
        id: String(ALLOWED),
        login: `user-${ALLOWED}`,
        name: "Made Up",
        image: "https://example.com/avatar.png",
      },
    });
  });

  test("the session cookies are HttpOnly, Secure and SameSite=Strict", async () => {
    const back = await signInAs(gateWith(SETTINGS), ALLOWED);

    const set = back.headers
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
    const started = await startSignIn(gateWith(SETTINGS));
    const [state] = started.headers.getSetCookie();

    expect(state).toContain("oauth_state=");
    expect(state).toContain("HttpOnly");
    expect(state).toContain("SameSite=Lax");
  });

  test("the session outlives a restart of the hub", async () => {
    const cookie = cookiesOf(await signInAs(gateWith(SETTINGS), ALLOWED));

    expect(await machines(gateWith(SETTINGS), { cookie })).toBe(200);
  });

  test("another id is refused and gets no session", async () => {
    const gate = gateWith(SETTINGS);
    const back = await signInAs(gate, STRANGER);

    expect(back.status).toBe(302);
    const location = new URL(back.headers.get("location") ?? "", ORIGIN);
    expect(location.pathname).toBe("/");
    expect(location.searchParams.get("error")).toBe("not_allowed");
    const cookie = cookiesOf(back);
    expect(cookie).not.toContain("session");
    expect(await machines(gate, { cookie })).toBe(401);
  });

  test("taking an id off the allowlist ends its session", async () => {
    const cookie = cookiesOf(await signInAs(gateWith(SETTINGS), ALLOWED));
    const without = gateWith({ ...SETTINGS, HUB_GITHUB_USERS: "17" });

    const way = await wayOf(without, cookie);

    expect(await machines(without, { cookie })).toBe(401);
    expect(way.user).toBeNull();
  });

  test("a session made with another hub token is refused", async () => {
    const cookie = cookiesOf(await signInAs(gateWith(SETTINGS), ALLOWED));

    const rotated = gateWith(
      SETTINGS,
      "another-made-up-hub-token-0123456789abcd"
    );

    expect(await machines(rotated, { cookie })).toBe(401);
  });

  test("signing out clears the session", async () => {
    const gate = gateWith(SETTINGS);
    const cookie = cookiesOf(await signInAs(gate, ALLOWED));

    const out = await hubAnswer(
      gate,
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
      gateWith(SETTINGS),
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

  test("Better Auth answers only the sign-in and its callback", async () => {
    const answer = await hubAnswer(
      gateWith(SETTINGS),
      request("POST", "/api/auth/update-user", { origin: ORIGIN }, "{}")
    );

    expect(answer.status).toBe(404);
  });

  test("the client secret is never sent to the browser", async () => {
    const started = await startSignIn(gateWith(SETTINGS));
    const sent = `${[...started.headers].join("\n")}\n${await started.text()}`;

    expect(sent).toContain(CLIENT_ID);
    expect(sent).not.toContain(CLIENT_SECRET);
  });
});

describe("the hub token while GitHub sign-in is on", () => {
  test("still works as a bearer", async () => {
    expect(
      await machines(gateWith(SETTINGS), { authorization: `Bearer ${TOKEN}` })
    ).toBe(200);
  });

  test("no longer signs the page in", async () => {
    const answer = await hubAnswer(
      gateWith(SETTINGS),
      request("POST", "/api/login", {}, JSON.stringify({ token: TOKEN }))
    );

    expect(answer.status).toBe(409);
    expect(answer).not.toBeInstanceOf(Response);
  });

  test("a session cookie made from the token is refused", async () => {
    const off = gateWith({});

    const login = await hubAnswer(
      off,
      request("POST", "/api/login", {}, JSON.stringify({ token: TOKEN }))
    );

    const cookie =
      login instanceof Response
        ? ""
        : (login.headers["set-cookie"]?.split(";")[0] ?? "");

    expect(await machines(off, { cookie })).toBe(200);
    expect(await machines(gateWith(SETTINGS), { cookie })).toBe(401);
  });
});

describe("with no allowlist", () => {
  test("GitHub sign-in is off and the page signs in with the token", async () => {
    const gate = gateWith({ ...SETTINGS, HUB_GITHUB_USERS: " " });

    expect(await wayOf(gate)).toEqual({ github: false, user: null });
    expect(
      statusOf(
        await hubAnswer(
          gate,
          request(
            "POST",
            SIGN_IN_PATH,
            { origin: ORIGIN, "content-type": "application/json" },
            JSON.stringify({ provider: "github", callbackURL: "/" })
          )
        )
      )
    ).toBe(401);
    expect(
      statusOf(
        await hubAnswer(
          gate,
          request("POST", "/api/login", {}, JSON.stringify({ token: TOKEN }))
        )
      )
    ).toBe(204);
  });
});

describe("GitHub settings", () => {
  test("an allowlist takes numeric ids only", () => {
    expect(
      Result.isFailure(
        githubSignInOf({ ...SETTINGS, HUB_GITHUB_USERS: "octocat" })
      )
    ).toBe(true);
  });

  test("an allowlist without the OAuth app or the hub's address turns sign-in off, and says why without the secret", () => {
    for (const missing of [
      { GITHUB_CLIENT_ID: "" },
      { GITHUB_CLIENT_SECRET: "" },
      { HUB_URL: "hub.example.com" },
    ]) {
      const signIn = githubSignInOf({ ...SETTINGS, ...missing });

      expect(Result.isFailure(signIn)).toBe(true);
      expect(Result.isFailure(signIn) && signIn.failure).not.toContain(
        CLIENT_SECRET
      );
    }
  });

  test("an allowlist names the accounts, never any GitHub account", () => {
    const signIn = githubSignInOf(SETTINGS);

    expect(
      Result.isSuccess(signIn) &&
        Option.map(signIn.success, ({ users }) => [...users])
    ).toEqual(Option.some(["17", String(ALLOWED)]));
  });
});

describe("the hub on Cloudflare", () => {
  const edgeHub = {
    token: TOKEN,
    signer: null,
    sealed: false,
    saved: { tunnels: {}, cloudflare: null },
    kv: memoryKv(),
    attachments: () => [],
    now: NOW,
  };

  const edgeStatus = async (gate: Gate, sent: HubRequest) => {
    const gated = await gate(sent);

    if (gated instanceof Response) {
      return gated.status;
    }

    const routed: Routed = edgeRoute(gated, edgeHub);

    return "status" in routed ? routed.status : 0;
  };

  test("takes the same GitHub session through the same gate", async () => {
    const gate = gateWith(SETTINGS);
    const cookie = cookiesOf(await signInAs(gate, ALLOWED));
    const url = `${ORIGIN}/api/machines`;

    expect(await edgeStatus(gate, request("GET", url, { cookie }))).toBe(200);
    expect(await edgeStatus(gate, request("GET", url))).toBe(401);
    expect(
      await edgeStatus(
        gate,
        request("GET", url, { authorization: `Bearer ${TOKEN}` })
      )
    ).toBe(200);
  });
});
