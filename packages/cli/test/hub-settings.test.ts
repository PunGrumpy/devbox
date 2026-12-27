import { describe, expect, test } from "bun:test";

import { route } from "../src/hub/api.ts";
import type { EdgeHub } from "../src/hub/api.ts";
import type { Caller } from "../src/hub/login.ts";
import { settingsOf } from "../src/hub/settings.ts";
import type { HubEnvironment } from "../src/hub/settings.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { CLIENT_ID, CLIENT_SECRET } from "./support/github.ts";
import { memoryKv } from "./support/kv.ts";
import { DEPLOY_TOKEN, READ_TOKEN } from "./support/tokens.ts";

const HOOK_SECRET = btoa("made-up-hook-secret-0123456789");
const HOOK_PATH = "/api/webhooks/1/made-up-hook-token";

const EVERYTHING = {
  DEVBOX_HUB_NOTIFY: `https://user:made-up-password@hooks.example.com${HOOK_PATH}`,
  DEVBOX_HUB_NOTIFY_SECRET: HOOK_SECRET,
  GITHUB_CLIENT_ID: CLIENT_ID,
  GITHUB_CLIENT_SECRET: CLIENT_SECRET,
  HUB_DEPLOY_TOKEN: DEPLOY_TOKEN,
  HUB_GITHUB_USERS: "4242, 5151",
  HUB_READ_TOKEN: READ_TOKEN,
  HUB_URL: "https://hub.example.com/anywhere",
} satisfies HubEnvironment;

const said = (env: HubEnvironment) => settingsOf(env, "cloudflare");

describe("how a hub says it is set up", () => {
  test("names who may sign in, which tokens are set and where notices go", () => {
    expect(said(EVERYTHING)).toMatchObject({
      address: "https://hub.example.com",
      notices: { host: "hooks.example.com", programs: true, signed: true },
      people: ["4242", "5151"],
      problems: { notices: [], tokens: [] },
      runsOn: "cloudflare",
      tokens: { deploy: true, read: true },
    });
  });

  test("says nothing is set when nothing is", () => {
    expect(said({})).toMatchObject({
      address: null,
      notices: null,
      people: [],
      problems: { notices: [], tokens: [] },
      tokens: { deploy: false, read: false },
    });
  });

  test("tells a webhook with no secret, and no programs, from one with both", () => {
    expect(
      said({
        DEVBOX_HUB_NOTIFY: "https://ntfy.example.com/devbox",
        DEVBOX_HUB_NOTIFY_REX: "0",
      }).notices
    ).toEqual({ host: "ntfy.example.com", programs: false, signed: false });
  });

  test.each([
    ["a webhook that is no URL", { DEVBOX_HUB_NOTIFY: "nowhere-made-up" }],
    [
      "a webhook with no https:// before it",
      { DEVBOX_HUB_NOTIFY: "made-up.example.com:8080/topic" },
    ],
    [
      "a webhook secret that is not base64",
      { ...EVERYTHING, DEVBOX_HUB_NOTIFY_SECRET: "made-up-not-base64!" },
    ],
    ["a token too short", { HUB_READ_TOKEN: "made-up-short" }],
    [
      "one token for both",
      { HUB_DEPLOY_TOKEN: READ_TOKEN, HUB_READ_TOKEN: READ_TOKEN },
    ],
  ] satisfies [string, HubEnvironment][])(
    "says why it cannot use %s, without its value",
    (_, env) => {
      const { notices, tokens } = said(env).problems;
      const problems = [...notices, ...tokens];

      expect(problems).toHaveLength(1);
      expect(problems.join("")).not.toContain("made-up");
    }
  );

  test("holds no secret", () => {
    const text = JSON.stringify(said(EVERYTHING));

    for (const secret of [
      CLIENT_ID,
      CLIENT_SECRET,
      DEPLOY_TOKEN,
      HOOK_PATH,
      HOOK_SECRET,
      READ_TOKEN,
      "made-up-password",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

const HUB = {
  attachments: () => [],
  kv: memoryKv(),
  now: 0,
  saved: { cloudflare: null, tunnels: {} },
  sealed: false,
  settings: said(EVERYTHING),
  signer: null,
} satisfies EdgeHub;

const ask = (method: string, caller: Caller) => {
  const routed = route(
    {
      caller,
      method,
      body: "",
      headers: { host: "hub.example.com" },
      url: "/api/settings",
    },
    HUB
  );

  if (!("status" in routed)) {
    throw new Error("the hub did not reply");
  }

  return routed;
};

describe("GET /api/settings", () => {
  test("answers a signed-in person, and no cache keeps it", () => {
    const { body, headers, status } = ask("GET", SIGNED_IN);

    expect(status).toBe(200);
    expect(headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(String(body))).toEqual(HUB.settings);
  });

  test("tells anyone else nothing, and changes nothing", () => {
    expect(ask("GET", SIGNED_OUT).status).toBe(401);
    expect(ask("POST", SIGNED_IN).status).toBe(405);
  });
});
