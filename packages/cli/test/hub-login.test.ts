import { afterAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import http from "node:http";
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
import { emptyMonth } from "../src/hub/month.ts";
import { freePort } from "../src/machine/proxy.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, start, statusOf, untilListening } from "./support/run.ts";

const TOKEN = "made-up-hub-token-0123456789abcdefghijklmnop";
const NOW = Date.parse("2026-11-27T12:00:00.000Z");
const MONTH = 2_592_000;
const EXPIRY = NOW / 1000 + MONTH;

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
  latest: { t3: null },
  looping: {},
  outages: [],
  watched: {},
  key: "made-up-public-key",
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
  body: string | null = ""
) =>
  ({
    method,
    url,
    body,
    headers: { host: "hub.tail1234.ts.net:3780", ...headers },
  }) satisfies HubRequest;

const answer = (r: HubRequest, now = NOW, token = TOKEN) =>
  route(r, { token, now, snapshot: SNAPSHOT, month: emptyMonth(now) }, page);

const reply = (r: HubRequest, now = NOW, token = TOKEN) => {
  const routed = answer(r, now, token);

  if (!("status" in routed)) {
    throw new Error(`asked ${routed.ask} instead of replying`);
  }

  return routed;
};

const errorOf = (r: Reply) =>
  readJson(Schema.Struct({ error: Schema.String }), String(r.body)).error;

const mac = (expiry: string, token = TOKEN) =>
  createHmac("sha256", token).update(expiry).digest("base64url");

const loginBody = (token: string) => JSON.stringify({ token });

const cookieFrom = (r: Reply) => r.headers["set-cookie"]?.split(";")[0] ?? "";

const SESSION = cookieFrom(
  reply(request("POST", "/api/login", {}, loginBody(TOKEN)))
);

describe("logging in", () => {
  test("the right token answers 204 with a 30 day session cookie the hub can check without keeping it", () => {
    const r = reply(request("POST", "/api/login", {}, loginBody(TOKEN)));
    expect(r.status).toBe(204);
    expect(r.body).toBe("");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["set-cookie"]).toBe(
      `devbox_hub=${EXPIRY}.${mac(String(EXPIRY))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`
    );
  });

  test("the cookie names its expiry, signed with the hub token, and never holds the token", () => {
    expect(SESSION).toBe(`devbox_hub=${EXPIRY}.${mac(String(EXPIRY))}`);
    expect(SESSION).not.toContain(TOKEN);
  });

  test("over HTTPS the cookie, and the one a logout sends, is Secure", () => {
    const https = "https://hub.example.com";

    const r = reply(
      request("POST", `${https}/api/login`, {}, loginBody(TOKEN))
    );

    expect(r.headers["set-cookie"]).toBe(
      `devbox_hub=${EXPIRY}.${mac(String(EXPIRY))}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`
    );

    const out = reply(
      request("POST", `${https}/api/logout`, { cookie: SESSION })
    );

    expect(out.headers["set-cookie"]).toBe(
      "devbox_hub=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"
    );
  });

  test("a wrong token: 403, and no cookie", () => {
    for (const wrong of [
      `${TOKEN.slice(1)}x`,
      "",
      TOKEN.toUpperCase(),
      `${TOKEN} `,
    ]) {
      const r = reply(request("POST", "/api/login", {}, loginBody(wrong)));
      expect(r.status).toBe(403);
      expect(errorOf(r)).toBe("That is not the hub token.");
      expect(r.headers["set-cookie"]).toBeUndefined();
    }
  });

  test("a body that is not {token}: 400", () => {
    for (const body of [
      "",
      "token",
      TOKEN,
      "null",
      "[]",
      JSON.stringify({ token: 7 }),
      JSON.stringify({ secret: TOKEN }),
      JSON.stringify({ token: TOKEN, admin: true }),
    ]) {
      const r = reply(request("POST", "/api/login", {}, body));
      expect(r.status).toBe(400);
      expect(r.headers["set-cookie"]).toBeUndefined();
    }
  });

  test("a body longer than a login: 413, and the connection closes", () => {
    const r = reply(request("POST", "/api/login", {}, null));
    expect(r.status).toBe(413);
    expect(r.headers.connection).toBe("close");
  });

  test("the login path takes POST, and GET to say the page signs in with the token", () => {
    expect(reply(request("PUT", "/api/login")).status).toBe(405);
    const way = reply(request("GET", "/api/login"));
    expect(way.status).toBe(200);
    expect(
      readJson(
        Schema.Struct({ github: Schema.Boolean, user: Schema.Null }),
        String(way.body)
      )
    ).toEqual({ github: false, user: null });
  });
});

const status = (headers: HubRequest["headers"], now = NOW, token = TOKEN) =>
  reply(request("GET", "/api/machines", headers), now, token).status;

describe("a logged in request", () => {
  test("carries the session cookie", () => {
    expect(status({ cookie: SESSION })).toBe(200);
    expect(status({ cookie: `theme=dark; ${SESSION}; other=1` })).toBe(200);
  });

  test("or the hub token as a bearer", () => {
    expect(status({ authorization: `Bearer ${TOKEN}` })).toBe(200);
  });

  test("and is answered with the snapshot, never kept by a cache", () => {
    const r = reply(request("GET", "/api/machines", { cookie: SESSION }));
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(String(r.body))).toEqual(SNAPSHOT);
  });
});

describe("a request that is not logged in: 401", () => {
  test("with nothing", () => {
    const r = reply(request("GET", "/api/machines"));
    expect(r.status).toBe(401);
    expect(errorOf(r)).toBe(
      "Sign in with the token that devbox hub token prints."
    );
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  test("anywhere under /api/, so a logged out caller cannot tell which paths exist", () => {
    for (const pathname of [
      "/api",
      "/api/",
      "/api/nope",
      "/api/machines/x",
      "/api/logout",
      "/api/machines/edge-7/update",
      "/api/machines/edge-7/pair",
    ]) {
      expect(reply(request("GET", pathname)).status).toBe(401);
    }

    expect(reply(request("POST", "/api/logout")).status).toBe(401);
  });

  test("with a wrong bearer token, or the token sent without Bearer", () => {
    expect(status({ authorization: `Bearer ${TOKEN.slice(1)}x` })).toBe(401);
    expect(status({ authorization: "Bearer " })).toBe(401);
    expect(status({ authorization: TOKEN })).toBe(401);
  });

  test("with a cookie past its expiry", () => {
    expect(status({ cookie: SESSION }, EXPIRY * 1000 - 1)).toBe(200);
    expect(status({ cookie: SESSION }, EXPIRY * 1000)).toBe(401);
  });

  test("with a cookie whose mac was changed", () => {
    const value = SESSION.split("=")[1] ?? "";
    const [expiry = "", sent = ""] = value.split(".");
    const flipped = `${sent.slice(0, -1)}${sent.endsWith("A") ? "B" : "A"}`;
    expect(status({ cookie: `devbox_hub=${expiry}.${flipped}` })).toBe(401);
    expect(status({ cookie: `devbox_hub=${expiry}.` })).toBe(401);
    expect(status({ cookie: `devbox_hub=${expiry}` })).toBe(401);
  });

  test("with a cookie whose expiry was pushed later without a new mac", () => {
    const sent = SESSION.split(".")[1] ?? "";
    expect(status({ cookie: `devbox_hub=${EXPIRY + MONTH}.${sent}` })).toBe(
      401
    );
  });

  test("with a cookie another hub made, or one made with a guess", () => {
    expect(
      status(
        { cookie: SESSION },
        NOW,
        "another-hub-token-0123456789abcdefghijklm"
      )
    ).toBe(401);
    expect(
      status({ cookie: `devbox_hub=${EXPIRY}.${mac(String(EXPIRY), "")}` })
    ).toBe(401);
    expect(status({ cookie: `devbox_hub=${EXPIRY}.${"A".repeat(43)}` })).toBe(
      401
    );
  });

  test("with the cookie under another name", () => {
    expect(
      status({ cookie: SESSION.replace("devbox_hub", "devbox_hub2") })
    ).toBe(401);
  });
});

describe("a page on another site", () => {
  const evil = "https://example.com";

  test("cannot POST anything, even with the token, and the check comes first: 403", () => {
    const signedIn = {
      origin: evil,
      authorization: `Bearer ${TOKEN}`,
      cookie: SESSION,
    };

    for (const pathname of [
      "/api/login",
      "/api/logout",
      "/api/machines/edge-7/update",
      "/api/machines/edge-7/pair",
      "/api/machines/edge-99/pair",
      "/api/nope",
      "/",
    ]) {
      const r = reply(request("POST", pathname, signedIn, loginBody(TOKEN)));
      expect(r.status).toBe(403);
      expect(errorOf(r)).toBe("This request came from a page on another site.");
      expect(r.headers["set-cookie"]).toBeUndefined();
    }
  });

  test("is refused for an Origin of null, one that is not a URL, or a request with no Host", () => {
    expect(
      reply(request("POST", "/api/login", { origin: "null" }, loginBody(TOKEN)))
        .status
    ).toBe(403);
    expect(
      reply(request("POST", "/api/login", { origin: "::" }, loginBody(TOKEN)))
        .status
    ).toBe(403);

    const hostless: HubRequest = {
      method: "POST",
      url: "/api/login",
      headers: { origin: "http://hub.tail1234.ts.net:3780" },
      body: loginBody(TOKEN),
    };

    expect(reply(hostless).status).toBe(403);
  });

  test("the hub's own page may post, and so may a client that names no origin", () => {
    const own = { origin: "http://HUB.tail1234.ts.net:3780" };
    expect(
      reply(request("POST", "/api/login", own, loginBody(TOKEN))).status
    ).toBe(204);
    expect(
      reply(request("POST", "/api/login", {}, loginBody(TOKEN))).status
    ).toBe(204);
  });

  test("a GET from it carries no cookie, because the cookie is SameSite=Strict, so it reads nothing", () => {
    expect(
      reply(request("GET", "/api/machines", { origin: evil })).status
    ).toBe(401);
  });

  test("a name that DNS points at the hub reaches only the static page, never the data", () => {
    const rebound = {
      host: "evil.example.com:3780",
      origin: "http://evil.example.com:3780",
    };

    expect(reply(request("GET", "/", rebound)).status).toBe(200);
    expect(reply(request("GET", "/api/machines", rebound)).status).toBe(401);
    expect(
      reply(request("POST", "/api/machines/edge-7/pair", rebound)).status
    ).toBe(401);
    expect(
      reply(request("POST", "/api/login", rebound, loginBody("guess"))).status
    ).toBe(403);
  });
});

describe("logging out", () => {
  test("answers 204 and tells the browser to forget the cookie", () => {
    const r = reply(request("POST", "/api/logout", { cookie: SESSION }));
    expect(r.status).toBe(204);
    expect(r.headers["set-cookie"]).toBe(
      "devbox_hub=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
    );
  });

  test("takes only POST", () => {
    expect(
      reply(request("GET", "/api/logout", { cookie: SESSION })).status
    ).toBe(405);
  });
});

describe("the page's static files", () => {
  test("stay open, because they hold no data", () => {
    expect(reply(request("GET", "/")).status).toBe(200);
    expect(reply(request("GET", "/nope")).status).toBe(404);
  });
});

describe("a request for a machine passes one admission step", () => {
  const signedIn = { cookie: SESSION };

  test("logged in, for a machine whose spoke trusts this hub: the hub asks that spoke", () => {
    for (const action of ["update", "pair"] as const) {
      const routed = answer(
        request("POST", `/api/machines/edge-7/${action}`, signedIn)
      );

      expect(routed).toEqual({ ask: action, machine: EDGE_7, fields: {} });
    }
  });

  test("logged out: 401, before the hub says whether the machine exists", () => {
    for (const action of ["update", "pair"]) {
      expect(
        reply(request("POST", `/api/machines/edge-7/${action}`)).status
      ).toBe(401);
      expect(
        reply(request("POST", `/api/machines/edge-99/${action}`)).status
      ).toBe(401);
    }
  });

  test("an unknown machine: 404", () => {
    for (const action of ["update", "pair"]) {
      expect(
        reply(request("POST", `/api/machines/edge-99/${action}`, signedIn))
          .status
      ).toBe(404);
    }
  });

  test("a machine whose spoke does not trust this hub, or has no spoke: 409", () => {
    for (const action of ["update", "pair"]) {
      const untrusted = reply(
        request("POST", `/api/machines/edge-8/${action}`, signedIn)
      );

      expect(untrusted.status).toBe(409);
      expect(errorOf(untrusted)).toBe("edge-8 does not trust this hub's key.");

      const none = reply(
        request("POST", `/api/machines/edge-9/${action}`, signedIn)
      );

      expect(errorOf(none)).toBe("edge-9 has no devbox spoke that answers.");
    }
  });

  test("an action the hub does not know is no machine path", () => {
    expect(
      reply(request("POST", "/api/machines/edge-7/untunnel", signedIn)).status
    ).toBe(404);
    expect(
      reply(request("POST", "/api/machines/edge-7/reboot", signedIn)).status
    ).toBe(404);
  });
});

const startHub = async () => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const empty = mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-"));

  const hub = start(
    { HOME: m.home },
    ["hub", "--port", String(port), "--ui", empty],
    {
      machine: m,
    }
  );

  await untilListening(hub);

  const issued = await devbox({ HOME: m.home }, ["hub", "token"], {
    machine: m,
  });

  return { hub, port, token: issued.out.trim() };
};

const started = await startHub();

describe("devbox hub, logged in through a browser", () => {
  const { hub, port, token } = started;
  const base = `http://127.0.0.1:${port}`;

  afterAll(async () => {
    await hub.stop();
  });

  const post = async (
    pathname: string,
    body: string,
    headers: Record<string, string> = {}
  ) => await fetch(`${base}${pathname}`, { method: "POST", headers, body });

  test("a login sets the cookie, the cookie reads the machines, and a logout clears it", async () => {
    expect(await statusOf(fetch(`${base}/api/machines`))).toBe(401);
    const login = await post("/api/login", loginBody(token), { origin: base });
    expect(login.status).toBe(204);
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    expect(cookie).toMatch(/^devbox_hub=\d+\.[A-Za-z0-9_-]{43}$/u);
    expect(
      await statusOf(fetch(`${base}/api/machines`, { headers: { cookie } }))
    ).toBe(200);
    const logout = await post("/api/logout", "", { cookie, origin: base });
    expect(logout.status).toBe(204);
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  test("a login with a huge body is cut off at a kilobyte and the hub still answers", async () => {
    const cutOff = Promise.withResolvers<number>();

    const req = http.request(
      `${base}/api/login`,
      { method: "POST" },
      (response) => {
        response.resume();
        cutOff.resolve(response.statusCode ?? 0);
      }
    );

    req.on("error", cutOff.reject);
    req.end(JSON.stringify({ token: "x".repeat(64 * 1024) }));
    const answered = await cutOff.promise;

    expect(answered).toBe(413);
    expect(await statusOf(post("/api/login", loginBody(token)))).toBe(204);
  });

  test("a login is never logged, right or wrong", async () => {
    await post("/api/login", loginBody("a-wrong-guess-0123456789"));
    expect(hub.err()).not.toContain(token);
    expect(hub.err()).not.toContain("a-wrong-guess-0123456789");
    expect(hub.out()).not.toContain(token);
  });
});
