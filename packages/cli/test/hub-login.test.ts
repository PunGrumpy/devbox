import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import http from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Machine } from "@devbox/machine/snapshot.ts";
import { Effect, Schema } from "effect";

import { route } from "../src/hub/hub.ts";
import type {
  HubMachine,
  HubRequest,
  HubSnapshot,
  Reply,
} from "../src/hub/hub.ts";
import { LOOK_INVITE_PATH } from "../src/hub/invite-ask.ts";
import type { Caller } from "../src/hub/login.ts";
import { emptyMonth } from "../src/hub/month.ts";
import { freePort } from "../src/machine/proxy.ts";
import { NOT_SET_UP, SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import {
  cookiesOf,
  githubSettings,
  OWNER_ID,
  SIGN_IN_SECRETS,
  signedInCookie,
} from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { start, statusOf, untilListening } from "./support/run.ts";
import { NOTHING_SET } from "./support/settings.ts";

const NOW = Date.parse("2026-11-27T12:00:00.000Z");

const machine = (machineName: string, trust: Machine["spoke"]) =>
  ({
    name: machineName,
    here: false,
    kind: "computer",
    state: "t3",
    tailscale: null,
    latencyMs: null,
    t3: null,
    vitals: null,
    spoke: trust,
    rex: null,
    apps: [],
    chosen: null,
    installed: null,
    settingUp: false,
    backup: null,
    units: null,
    devbox: null,
    runs: null,
    lastHeard: null,
    tunnel: null,
  }) satisfies HubMachine;

const EDGE_7 = machine("edge-7", "trusted");

const SNAPSHOT: HubSnapshot = {
  generatedAt: "2026-11-27T12:00:00.000Z",
  tailscale: true,
  machines: [EDGE_7, machine("edge-8", "untrusted"), machine("edge-9", null)],
  history: {
    sampleSeconds: 60,
    startedAt: "2026-11-27T12:00:00.000Z",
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

const page = (pathname: string) =>
  pathname === "/"
    ? { body: new TextEncoder().encode("<!doctype html>"), path: "/index.html" }
    : undefined;

const request = (
  method: string,
  url: string,
  headers: HubRequest["headers"] = {},
  caller: Caller = SIGNED_IN,
  body: string | null = ""
) =>
  ({
    method,
    url,
    body,
    caller,
    headers: { host: "hub.tail1234.ts.net:3780", ...headers },
  }) satisfies HubRequest;

const answer = (r: HubRequest) =>
  route(
    r,
    {
      now: NOW,
      snapshot: SNAPSHOT,
      month: emptyMonth(NOW),
      skillLists: memoryKv(),
      settings: NOTHING_SET,
    },
    page
  );

const reply = (r: HubRequest) => {
  const routed = answer(r);

  if (!("status" in routed)) {
    throw new Error(`asked ${routed.ask} instead of replying`);
  }

  return routed;
};

const errorOf = (r: Reply) =>
  readJson(Schema.Struct({ error: Schema.String }), String(r.body)).error;

const status = (caller: Caller, headers: HubRequest["headers"] = {}) =>
  reply(request("GET", "/api/machines", headers, caller)).status;

describe("a signed-in request", () => {
  test("is answered with the snapshot, never kept by a cache", () => {
    const r = reply(request("GET", "/api/machines"));
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(String(r.body))).toEqual(SNAPSHOT);
  });

  test("is answered with nothing between the values, which the page would only throw away", () => {
    const text = String(reply(request("GET", "/api/machines")).body);

    expect(text).toBe(`${JSON.stringify(JSON.parse(text))}\n`);
  });
});

describe("a request with no signed-in caller: 401", () => {
  test("says to sign in with GitHub, and asks for no bearer", () => {
    const r = reply(request("GET", "/api/machines", {}, SIGNED_OUT));
    expect(r.status).toBe(401);
    expect(errorOf(r)).toBe("Sign in with GitHub.");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["www-authenticate"]).toBeUndefined();
  });

  test("says GitHub sign-in is not set up on a hub without its settings", () => {
    const r = reply(request("GET", "/api/machines", {}, NOT_SET_UP));
    expect(r.status).toBe(401);
    expect(errorOf(r)).toBe("GitHub sign-in is not set up on this hub.");
    expect(r.headers["www-authenticate"]).toBeUndefined();
  });

  test("whatever header it carries, because only the gate says who a request is from", () => {
    for (const caller of [SIGNED_OUT, NOT_SET_UP]) {
      expect(
        status(caller, {
          authorization: "Bearer made-up-login-token-0123456789abcdefghijklm",
        })
      ).toBe(401);
      expect(status(caller, { cookie: "devbox_hub=1.made-up" })).toBe(401);
    }
  });

  test("anywhere under /api/, so a signed out caller cannot tell which paths exist", () => {
    for (const caller of [SIGNED_OUT, NOT_SET_UP]) {
      for (const pathname of [
        "/api",
        "/api/",
        "/api/nope",
        "/api/machines/x",
        "/api/logout",
        "/api/machines/edge-7/update",
        "/api/machines/edge-7/pair",
      ]) {
        expect(reply(request("GET", pathname, {}, caller)).status).toBe(401);
      }

      expect(reply(request("POST", "/api/logout", {}, caller)).status).toBe(
        401
      );
    }
  });
});

const SignInWay = Schema.Struct({
  signIn: Schema.Literals(["ready", "not-set-up"]),
  user: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      login: Schema.String,
      name: Schema.String,
      image: Schema.NullOr(Schema.String),
    })
  ),
});

const wayOf = (caller: Caller) =>
  readJson(
    SignInWay,
    String(reply(request("GET", "/api/login", {}, caller)).body)
  );

describe("/api/login, which needs no login", () => {
  test("GET says whether the hub can sign anyone in, and who the request is signed in as", () => {
    expect(wayOf(SIGNED_IN)).toEqual({
      signIn: "ready",
      user: SIGNED_IN.user,
    });
    expect(wayOf(SIGNED_OUT)).toEqual({ signIn: "ready", user: null });
    expect(wayOf(NOT_SET_UP)).toEqual({ signIn: "not-set-up", user: null });
  });

  test("takes GET only, so no token signs anyone in: 405", () => {
    for (const caller of [SIGNED_IN, SIGNED_OUT, NOT_SET_UP]) {
      for (const method of ["POST", "PUT", "DELETE"]) {
        const r = reply(
          request(
            method,
            "/api/login",
            {},
            caller,
            JSON.stringify({ token: "made-up-login-token" })
          )
        );

        expect(r.status).toBe(405);
        expect(r.headers.allow).toBe("GET");
        expect(r.headers["set-cookie"]).toBeUndefined();
      }
    }
  });
});

describe("a page on another site", () => {
  const evil = "https://example.com";

  test("cannot POST anything, even signed in, and the check comes first: 403", () => {
    for (const pathname of [
      "/api/login",
      "/api/logout",
      "/api/machines/edge-7/update",
      "/api/machines/edge-7/pair",
      "/api/machines/edge-99/pair",
      "/api/nope",
      "/",
    ]) {
      const r = reply(request("POST", pathname, { origin: evil }));
      expect(r.status).toBe(403);
      expect(errorOf(r)).toBe("This request came from a page on another site.");
      expect(r.headers["set-cookie"]).toBeUndefined();
    }
  });

  test("is refused for an Origin of null, one that is not a URL, or a request with no Host", () => {
    const update = "/api/machines/edge-7/update";
    expect(reply(request("POST", update, { origin: "null" })).status).toBe(403);
    expect(reply(request("POST", update, { origin: "::" })).status).toBe(403);

    const hostless: HubRequest = {
      method: "POST",
      url: update,
      headers: { origin: "http://hub.tail1234.ts.net:3780" },
      body: "",
      caller: SIGNED_IN,
    };

    expect(reply(hostless).status).toBe(403);
  });

  test("the hub's own page may post, and so may a client that names no origin", () => {
    const update = "/api/machines/edge-7/update";
    const own = { origin: "http://HUB.tail1234.ts.net:3780" };
    expect(answer(request("POST", update, own))).toMatchObject({
      ask: "update",
    });
    expect(answer(request("POST", update))).toMatchObject({ ask: "update" });
  });

  test("a GET from it carries no session, because the cookie is SameSite=Strict, so it reads nothing", () => {
    expect(
      reply(request("GET", "/api/machines", { origin: evil }, SIGNED_OUT))
        .status
    ).toBe(401);
  });

  test("a name that DNS points at the hub reaches only the static page, never the data", () => {
    const rebound = {
      host: "evil.example.com:3780",
      origin: "http://evil.example.com:3780",
    };

    expect(reply(request("GET", "/", rebound, SIGNED_OUT)).status).toBe(200);
    expect(
      reply(request("GET", "/api/machines", rebound, SIGNED_OUT)).status
    ).toBe(401);
    expect(
      reply(request("POST", "/api/machines/edge-7/pair", rebound, SIGNED_OUT))
        .status
    ).toBe(401);
  });
});

describe("logging out", () => {
  test("takes only POST, which the gate answers", () => {
    expect(reply(request("GET", "/api/logout")).status).toBe(405);
  });
});

describe("the page's static files", () => {
  test("stay open, because they hold no data", () => {
    for (const caller of [SIGNED_OUT, NOT_SET_UP]) {
      expect(reply(request("GET", "/", {}, caller)).status).toBe(200);
      expect(reply(request("GET", "/nope", {}, caller)).status).toBe(404);
    }
  });
});

describe("a request for a machine passes one admission step", () => {
  test("signed in, for a machine whose spoke trusts this hub: the hub asks that spoke", () => {
    for (const action of ["update", "pair"] as const) {
      const routed = answer(request("POST", `/api/machines/edge-7/${action}`));

      expect(routed).toEqual({ ask: action, machine: EDGE_7, fields: {} });
    }
  });

  test("signed out: 401, before the hub says whether the machine exists", () => {
    for (const caller of [SIGNED_OUT, NOT_SET_UP]) {
      for (const action of ["update", "pair"]) {
        for (const name of ["edge-7", "edge-99"]) {
          expect(
            reply(
              request("POST", `/api/machines/${name}/${action}`, {}, caller)
            ).status
          ).toBe(401);
        }
      }
    }
  });

  test("an unknown machine: 404", () => {
    for (const action of ["update", "pair"]) {
      expect(
        reply(request("POST", `/api/machines/edge-99/${action}`)).status
      ).toBe(404);
    }
  });

  test("a machine whose spoke does not trust this hub, or has no spoke: 409", () => {
    for (const action of ["update", "pair"]) {
      const untrusted = reply(
        request("POST", `/api/machines/edge-8/${action}`)
      );

      expect(untrusted.status).toBe(409);
      expect(errorOf(untrusted)).toBe(
        "edge-8 does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it."
      );

      const none = reply(request("POST", `/api/machines/edge-9/${action}`));

      expect(errorOf(none)).toBe(
        "The daemon on edge-9 does not answer this hub, so nothing was done. Check that edge-9 is on, then try again. If you code on it, run devbox up there."
      );
    }
  });

  test("an action the hub does not know is no machine path", () => {
    expect(reply(request("POST", "/api/machines/edge-7/untunnel")).status).toBe(
      404
    );
    expect(reply(request("POST", "/api/machines/edge-7/shell")).status).toBe(
      404
    );
  });
});

const startHub = async (
  settingsFor: (base: string) => Readonly<Record<string, string>>
) => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const base = `http://127.0.0.1:${port}`;
  const empty = mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-"));

  const hub = start(
    { HOME: m.home, ...settingsFor(base) },
    ["hub", "--port", String(port), "--ui", empty],
    { machine: m }
  );

  await untilListening(hub);

  return { hub, base };
};

const Way = Schema.fromJsonString(SignInWay);

const wayAt = async (base: string, cookie = "") => {
  const answered = await fetch(`${base}/api/login`, { headers: { cookie } });

  return Schema.decodeUnknownSync(Way)(await answered.text());
};

const statusLineOf = async (base: string, target: string) => {
  const { hostname, port } = new URL(base);
  const { promise, resolve } = Promise.withResolvers<string>();
  const socket = connect(Number(port), hostname);
  let said = "";
  socket.on("data", (chunk) => {
    said += String(chunk);
  });
  socket.on("close", () => {
    resolve(said.split("\r\n")[0] ?? "");
  });
  socket.write(
    `GET ${target} HTTP/1.1\r\nhost: ${hostname}\r\nconnection: close\r\n\r\n`
  );

  return await promise;
};

const ready = await startHub(githubSettings);

describe("devbox hub, signed in through GitHub", () => {
  const { hub, base } = ready;

  afterAll(async () => {
    await hub.stop();
  });

  const post = async (
    pathname: string,
    body: string,
    headers: Record<string, string> = {}
  ) => await fetch(`${base}${pathname}`, { method: "POST", headers, body });

  test("sign-in sets the session, the session reads the machines, and a logout clears it", async () => {
    expect(await statusOf(fetch(`${base}/api/machines`))).toBe(401);
    expect(await wayAt(base)).toEqual({ signIn: "ready", user: null });

    const cookie = await signedInCookie(base);

    expect(
      await statusOf(fetch(`${base}/api/machines`, { headers: { cookie } }))
    ).toBe(200);
    const way = await wayAt(base, cookie);
    expect(way.user?.id).toBe(String(OWNER_ID));

    const logout = await post("/api/logout", "", { cookie, origin: base });
    expect(logout.status).toBe(200);
    expect(logout.headers.getSetCookie().join("\n")).toContain("Max-Age=0");
    expect(cookiesOf(logout)).toBe("");
  });

  test("no bearer and no POST to /api/login lets anyone in", async () => {
    const statuses = await Promise.all(
      ["made-up-login-token-0123456789abcdefghijklm", "x"].map(
        async (bearer) =>
          await statusOf(
            fetch(`${base}/api/machines`, {
              headers: { authorization: `Bearer ${bearer}` },
            })
          )
      )
    );

    expect(statuses).toEqual([401, 401]);

    const login = await post(
      "/api/login",
      JSON.stringify({ token: "made-up-login-token" })
    );

    expect(login.status).toBe(405);
    expect(login.headers.get("allow")).toBe("GET");
    expect(login.headers.get("set-cookie")).toBeNull();
  });

  test("a sign-in with a huge body is cut off at a kilobyte and the hub still answers", async () => {
    const cutOff = Promise.withResolvers<number>();

    const req = http.request(
      `${base}/api/auth/sign-in/social`,
      { method: "POST" },
      (response) => {
        response.resume();
        cutOff.resolve(response.statusCode ?? 0);
      }
    );

    req.on("error", cutOff.reject);
    req.end(JSON.stringify({ provider: "x".repeat(64 * 1024) }));

    expect(await cutOff.promise).toBe(413);
    expect(await statusOf(fetch(`${base}/api/login`))).toBe(200);
  });

  test("reads 1024 bytes about an invite and no more, from anybody", async () => {
    const token = JSON.stringify({ token: "x" });

    const statuses = await Promise.all(
      [1024, 1025].map(
        async (bytes) =>
          await statusOf(post(LOOK_INVITE_PATH, token.padEnd(bytes)))
      )
    );

    expect(statuses).toEqual([404, 413]);
  });

  test("a request for an address that is no URL gets 400 and leaves the hub up", async () => {
    expect(await statusLineOf(base, "//")).toBe("HTTP/1.1 400 Bad Request");
    expect(await statusLineOf(base, "http://[")).toBe(
      "HTTP/1.1 400 Bad Request"
    );
    expect(await statusOf(fetch(`${base}/api/login`))).toBe(200);
  });

  test("the client secret, the session key and the access token are never logged", async () => {
    await signedInCookie(base);

    for (const secret of SIGN_IN_SECRETS) {
      expect(hub.err()).not.toContain(secret);
      expect(hub.out()).not.toContain(secret);
    }
  });
});

const notSetUp = await startHub(() => ({}));

describe("devbox hub with no GitHub sign-in settings", () => {
  const { hub, base } = notSetUp;

  afterAll(async () => {
    await hub.stop();
  });

  test("starts, and says once why nobody can sign in", () => {
    expect(
      hub
        .err()
        .split(
          "Nobody can sign in to the hub page until GitHub sign-in is set up"
        )
    ).toHaveLength(2);
  });

  test("says so to the page, and answers every human route 401", async () => {
    expect(await wayAt(base)).toEqual({ signIn: "not-set-up", user: null });

    const machines = await fetch(`${base}/api/machines`);
    expect(machines.status).toBe(401);
    expect(await machines.json()).toEqual({
      error: "GitHub sign-in is not set up on this hub.",
    });
  });

  test("answers a sign-in 503", async () => {
    const answered = await fetch(`${base}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { origin: base, "content-type": "application/json" },
      body: JSON.stringify({ provider: "github", callbackURL: "/" }),
    });

    expect(answered.status).toBe(503);
  });
});
