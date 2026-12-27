import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { pickingAccount } from "../../../apps/hub/lib/github-account.ts";
import { SIGN_IN_PATH } from "../src/hub/github.ts";
import type { Received } from "../src/hub/login.ts";
import {
  approvedAt,
  cookiesOf,
  fakeGitHub,
  gateWith,
  githubSettings,
  OWNER_ID,
  Started,
} from "./support/github.ts";
import { readJson } from "./support/json.ts";

const ORIGIN = "https://hub.example.com";

const github = fakeGitHub((id) => ({
  email: `user-${id}@example.com`,
  login: `user-${id}`,
}));

const verifiers: string[] = [];

const listening = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (asked) => {
    const { pathname, search } = new URL(asked.url);
    const body = await asked.text();
    const verifier = new URLSearchParams(body).get("code_verifier");

    if (verifier !== null) {
      verifiers.push(verifier);
    }

    return await fetch(new URL(`${pathname}${search}`, github.url), {
      body: asked.method === "GET" ? null : body,
      headers: asked.headers,
      method: asked.method,
      redirect: "manual",
    });
  },
});

afterAll(async () => {
  await listening.stop(true);
  await github.stop(true);
});

const gate = gateWith(githubSettings(ORIGIN, [OWNER_ID], listening.url.origin));

const ask = async (
  method: string,
  url: string,
  headers: Received["headers"],
  body: string | null = ""
) =>
  await gate({
    body,
    method,
    url,
    headers: { host: "hub.example.com", ...headers },
  });

test("asking GitHub for another account leaves the sign-in's state and PKCE whole", async () => {
  const started = await ask(
    "POST",
    SIGN_IN_PATH,
    { origin: ORIGIN, "content-type": "application/json" },
    JSON.stringify({ callbackURL: "/", provider: "github" })
  );

  if (!(started instanceof Response)) {
    throw new TypeError("The hub routed the sign-in.");
  }

  const { url } = readJson(Started, await started.clone().text());
  const before = new URL(url).searchParams;
  const picking = pickingAccount(url, "octocat");
  const after = new URL(picking).searchParams;

  expect(Object.fromEntries(after)).toEqual({
    ...Object.fromEntries(before),
    login: "octocat",
    prompt: "select_account",
  });

  const returned = await ask("GET", await approvedAt(picking, OWNER_ID), {
    cookie: cookiesOf(started),
  });

  if (!(returned instanceof Response)) {
    throw new TypeError("The hub routed the callback.");
  }

  expect(returned.headers.get("location")).toBe("/");
  expect(
    await ask("GET", "/api/people", { cookie: cookiesOf(returned) })
  ).toMatchObject({
    caller: { kind: "signed-in", user: { id: String(OWNER_ID) } },
  });

  expect(after.get("code_challenge_method")).toBe("S256");
  expect(
    verifiers.map((verifier) =>
      createHash("sha256").update(verifier).digest("base64url")
    )
  ).toEqual([after.get("code_challenge") ?? "none"]);
});
