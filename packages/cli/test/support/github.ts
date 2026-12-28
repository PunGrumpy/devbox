import { createHmac } from "node:crypto";

import { Schema } from "effect";

import { CALLBACK_PATH, gateOf, SIGN_IN_PATH } from "../../src/hub/github.ts";
import type { GitHubSettings } from "../../src/hub/github.ts";
import { membersIn } from "../../src/hub/people.ts";
import { readJson } from "./json.ts";
import { databaseOver, memorySql } from "./record.ts";

/** The made-up GitHub user id every hub in the tests allows, unless a test says otherwise. */
export const OWNER_ID = 4242;

/** A made-up GitHub user id that no hub in the tests allows. */
export const STRANGER_ID = 9999;

export const CLIENT_ID = "made-up-client-id";
export const CLIENT_SECRET = "made-up-client-secret-0123456789";

const ACCESS_TOKEN = "made-up-access-token-";
const CODE = "made-up-code-";

/** The access token the fake GitHub gives the user `id`. */
export const accessTokenOf = (id: number) => `${ACCESS_TOKEN}${id}`;

const SESSION_KEY = createHmac("sha256", CLIENT_SECRET)
  .update("devbox hub github session")
  .digest();

/**
 * What no reply, log or error may hold: the client secret, the session key made from it in any
 * common spelling, and the access tokens the fake GitHub gives.
 */
export const SIGN_IN_SECRETS: readonly string[] = [
  CLIENT_SECRET,
  SESSION_KEY.toString("base64url"),
  SESSION_KEY.toString("base64"),
  SESSION_KEY.toString("hex"),
  accessTokenOf(OWNER_ID),
  accessTokenOf(STRANGER_ID),
];

const WITH_ADDRESSES = "-with-addresses";

const idOf = (text: string | null, prefix: string) =>
  text?.startsWith(prefix) === true
    ? Number(text.slice(prefix.length).replace(WITH_ADDRESSES, ""))
    : Number.NaN;

const askedFor = (scopes: string | null) =>
  scopes?.split(" ").includes("user:email") === true ? WITH_ADDRESSES : "";

const authorize = (asked: URL) => {
  const back = asked.searchParams.get("redirect_uri");
  const id = Number(asked.searchParams.get("as"));

  if (
    asked.searchParams.get("client_id") !== CLIENT_ID ||
    back === null ||
    !Number.isInteger(id)
  ) {
    return new Response("unknown client", { status: 400 });
  }

  const to = new URL(back);
  to.searchParams.set(
    "code",
    `${CODE}${id}${askedFor(asked.searchParams.get("scope"))}`
  );
  to.searchParams.set("state", asked.searchParams.get("state") ?? "");

  return new Response(null, { status: 302, headers: { location: to.href } });
};

const exchange = async (asked: Request) => {
  const form = new URLSearchParams(await asked.text());
  const code = form.get("code");
  const id = idOf(code, CODE);
  const more = code?.endsWith(WITH_ADDRESSES) === true ? WITH_ADDRESSES : "";

  return form.get("client_id") === CLIENT_ID && Number.isInteger(id)
    ? Response.json({
        access_token: `${accessTokenOf(id)}${more}`,
        token_type: "bearer",
        scope: more === "" ? "read:user" : "read:user,user:email",
      })
    : Response.json({ error: "bad_verification_code" });
};

interface GitHubAddress {
  readonly email: string;
  readonly verified: boolean;
}

interface GitHubAccount {
  readonly login: string;
  readonly email: string;
  /** Every address the account has. Its one `email`, verified, when left out, and null for an error. */
  readonly emails?: readonly GitHubAddress[] | null;
}

type AccountOf = (id: number) => GitHubAccount | null;

const madeUpAccount = ((id) => ({
  login: `user-${id}`,
  email: `user-${id}@example.com`,
})) satisfies AccountOf;

const api = (asked: Request, pathname: string, accountOf: AccountOf) => {
  const authorization = asked.headers.get("authorization");
  const id = idOf(authorization, `Bearer ${ACCESS_TOKEN}`);

  if (!Number.isInteger(id)) {
    return new Response(null, { status: 401 });
  }

  const account = accountOf(id);

  if (account === null) {
    return new Response("<!doctype html>GitHub is having a problem");
  }

  const { email, emails = [{ email, verified: true }], login } = account;

  if (pathname === "/user") {
    return Response.json({
      id,
      login,
      name: "Made Up",
      email: null,
      avatar_url: "https://example.com/avatar.png",
    });
  }

  return pathname === "/user/emails" &&
    emails !== null &&
    authorization?.endsWith(WITH_ADDRESSES) === true
    ? Response.json(emails.map((each) => ({ ...each, primary: false })))
    : new Response(null, { status: 404 });
};

/**
 * A fake GitHub on loopback, with what it says of each account, or null for an account whose page
 * is an error in HTML. It answers GitHub's authorize page, its token exchange and what it says of an
 * account. As on the real one, a token reads an account's addresses only when the sign-in asked for
 * `user:email`. Its authorize page signs in the user whose id the address names in `as`, which the real
 * one never reads.
 */
export const fakeGitHub = (accountOf: AccountOf) => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (asked) => {
      const url = new URL(asked.url);

      if (url.pathname === "/login/oauth/authorize") {
        return authorize(url);
      }

      if (url.pathname === "/login/oauth/access_token") {
        return await exchange(asked);
      }

      return api(asked, url.pathname, accountOf);
    },
  });

  server.unref();

  return server;
};

const FAKE_GITHUB = fakeGitHub(madeUpAccount).url.origin;

/** The settings that point a hub opened at `hubUrl` at a fake GitHub, allowing `users`. */
export const githubSettings = (
  hubUrl: string,
  users: readonly number[] = [OWNER_ID],
  github: string = FAKE_GITHUB
) => ({
  HUB_GITHUB_USERS: users.join(","),
  GITHUB_CLIENT_ID: CLIENT_ID,
  GITHUB_CLIENT_SECRET: CLIENT_SECRET,
  HUB_URL: hubUrl,
  HUB_GITHUB_URL: github,
  HUB_GITHUB_API_URL: github,
});

/** What signs people in to a hub that starts with `settings` on what `sql` holds. */
export const gateWith = (settings: GitHubSettings, sql = memorySql()) => {
  const { people, signIn } = membersIn(databaseOver(sql), settings);

  return gateOf(signIn, people);
};

/** Sends a request to a hub, by path, and gives its response without following a redirect. */
export type Send = (
  method: "GET" | "POST",
  pathname: string,
  headers: Readonly<Record<string, string>>,
  body: string
) => Promise<Response>;

/** Sends to the hub at `base` over HTTP. */
export const hubAt = (base: string) => {
  const send: Send = async (method, pathname, headers, body) =>
    await fetch(`${base}${pathname}`, {
      method,
      headers,
      body: method === "GET" ? undefined : body,
      redirect: "manual",
    });

  return send;
};

/** The cookies a response sets, as a browser would send them back. */
export const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .filter((line) => !line.includes("Max-Age=0"))
    .map((line) => line.split(";")[0] ?? "")
    .join("; ");

/** GitHub's address, which the hub gave the page to sign in at. */
export const Started = Schema.Struct({
  url: Schema.String,
  redirect: Schema.Boolean,
});

/** Signs in the user `id` at GitHub's `address`, and gives the path GitHub sends the browser back to. */
export const approvedAt = async (address: string, id: number) => {
  const asked = new URL(address);
  asked.searchParams.set("as", String(id));
  const approved = await fetch(asked, { redirect: "manual" });
  const back = new URL(approved.headers.get("location") ?? "", address);

  if (back.pathname !== CALLBACK_PATH) {
    throw new Error(`GitHub sent the browser to ${back.pathname}`);
  }

  return `${back.pathname}${back.search}`;
};

/**
 * Walks GitHub sign-in as a browser does, against a hub opened at `origin`: the page asks for
 * GitHub's address, GitHub signs in the user `id` and sends the browser back to the callback. Gives
 * each response and the session cookies the browser then holds.
 */
export const walkSignIn = async (send: Send, origin: string, id = OWNER_ID) => {
  const started = await send(
    "POST",
    SIGN_IN_PATH,
    { origin, "content-type": "application/json" },
    JSON.stringify({ callbackURL: "/", provider: "github" })
  );

  const { url } = readJson(Started, await started.clone().text());

  const returned = await send(
    "GET",
    await approvedAt(url, id),
    { cookie: cookiesOf(started) },
    ""
  );

  return { started, returned, cookie: cookiesOf(returned) };
};

/** Signs in to the hub at `base` as the user `id`, and gives the session cookies. */
export const signedInCookie = async (base: string, id = OWNER_ID) => {
  const { cookie } = await walkSignIn(hubAt(base), base, id);

  return cookie;
};
