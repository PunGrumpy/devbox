import { createHmac } from "node:crypto";

import { Http } from "@devbox/machine/http.ts";
import { betterAuth } from "better-auth";
import { genericOAuth } from "better-auth/plugins";
import { Effect, Option, Result, Schema } from "effect";

import { crossSite, NOT_SET_UP, refuse } from "./login.ts";
import type {
  Caller,
  GitHubUser,
  HubRequest,
  Received,
  Reply,
} from "./login.ts";
import type { Role } from "./roles.ts";

/** Where GitHub signs people in and where its API answers. */
export interface GitHubHosts {
  /** The web origin, which the authorize and token addresses start with. */
  readonly web: string;
  /** The API's base address, with no slash at the end. */
  readonly api: string;
}

/** What the hub needs to sign the page in with GitHub. */
export interface GitHubSignIn {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Numeric GitHub user ids of the accounts that are always owners of the hub. */
  readonly users: ReadonlySet<string>;
  /** The origin the browser opens the hub at, which the OAuth app's callback URL starts with. */
  readonly origin: string;
  readonly hosts: GitHubHosts;
}

/** The settings both hub forms read GitHub sign-in from. */
export interface GitHubSettings {
  readonly HUB_GITHUB_USERS?: string;
  readonly GITHUB_CLIENT_ID?: string;
  readonly GITHUB_CLIENT_SECRET?: string;
  readonly HUB_URL?: string;
  /** The web origin of a GitHub that is not github.com. Set with `HUB_GITHUB_API_URL` or not at all. */
  readonly HUB_GITHUB_URL?: string;
  /** The API base of a GitHub that is not github.com. Set with `HUB_GITHUB_URL` or not at all. */
  readonly HUB_GITHUB_API_URL?: string;
}

const GITHUB: GitHubHosts = {
  web: "https://github.com",
  api: "https://api.github.com",
};

const USER_ID = /^[1-9]\d{0,19}$/u;

const LOOPBACK: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

const originOf = (url: string) => {
  if (!URL.canParse(url)) {
    return;
  }

  const parsed = new URL(url);

  return parsed.protocol === "https:" || parsed.protocol === "http:"
    ? parsed.origin
    : undefined;
};

const githubUrlOf = (url: string) => {
  if (!URL.canParse(url)) {
    return;
  }

  const parsed = new URL(url);

  return parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname))
    ? parsed
    : undefined;
};

const notSetUp = (why: string) =>
  Result.fail(
    `Nobody can sign in to the hub page until GitHub sign-in is set up: ${why}`
  ) satisfies Result.Result<never, string>;

const hostsOf = (settings: GitHubSettings) => {
  const web = settings.HUB_GITHUB_URL?.trim() ?? "";
  const api = settings.HUB_GITHUB_API_URL?.trim() ?? "";

  if (web === "" && api === "") {
    return Result.succeed(GITHUB);
  }

  if (web === "" || api === "") {
    return notSetUp(
      "set both HUB_GITHUB_URL and HUB_GITHUB_API_URL, or neither"
    );
  }

  const webUrl = githubUrlOf(web);
  const apiUrl = githubUrlOf(api);

  if (webUrl === undefined || apiUrl === undefined) {
    return notSetUp(
      "HUB_GITHUB_URL and HUB_GITHUB_API_URL take https, or http to localhost or 127.0.0.1"
    );
  }

  return Result.succeed<GitHubHosts>({
    web: webUrl.origin,
    api: `${apiUrl.origin}${apiUrl.pathname.replace(/\/$/u, "")}`,
  });
};

const appOf = (settings: GitHubSettings) => {
  const clientId = settings.GITHUB_CLIENT_ID?.trim() ?? "";
  const clientSecret = settings.GITHUB_CLIENT_SECRET?.trim() ?? "";

  if (clientId === "" || clientSecret === "") {
    return notSetUp("set both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET");
  }

  const origin = originOf(settings.HUB_URL?.trim() ?? "");

  if (origin === undefined) {
    return notSetUp("set HUB_URL to the address the page is opened at");
  }

  return Result.succeed({ clientId, clientSecret, origin });
};

/**
 * GitHub sign-in as the settings describe it, or why nobody can sign in. It is set up only when
 * `HUB_GITHUB_USERS`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_URL` are all valid, and
 * `HUB_GITHUB_URL` and `HUB_GITHUB_API_URL` are both valid or both unset. Sign-in is never open to
 * any GitHub account. The reason never holds the client secret.
 */
export const githubSignInOf = (settings: GitHubSettings) => {
  const listed = (settings.HUB_GITHUB_USERS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");

  if (listed.length === 0) {
    return notSetUp(
      "set HUB_GITHUB_USERS to the numeric GitHub user ids that may sign in"
    );
  }

  if (!listed.every((id) => USER_ID.test(id))) {
    return notSetUp(
      "HUB_GITHUB_USERS takes numeric GitHub user ids, separated by commas"
    );
  }

  return Result.flatMap(appOf(settings), (app) =>
    Result.map(
      hostsOf(settings),
      (hosts) =>
        ({ ...app, hosts, users: new Set(listed) }) satisfies GitHubSignIn
    )
  );
};

/** The most of a sign-in body the hub reads. */
export const MAX_SIGN_IN_BYTES = 1024;

/** Where the page asks Better Auth for GitHub's sign-in address. */
export const SIGN_IN_PATH = "/api/auth/sign-in/social";

/** The path GitHub sends the browser back to, which the OAuth app's callback URL names. */
export const CALLBACK_PATH = "/api/auth/callback/github";

const LOGOUT_PATH = "/api/logout";

const SESSION_SECONDS = 7 * 24 * 60 * 60;

const Profile = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.Number,
    login: Schema.String,
    name: Schema.NullOr(Schema.String),
    avatar_url: Schema.String,
  })
);

const Subject = Schema.Struct({ id: Schema.String });

const okText = async (response: Response) =>
  response.ok ? await response.text() : "";

const ASK_MS = 10_000;

/**
 * GitHub's answer to a GET of `path` in its API, or none when it gives none in time. The hub asks as
 * its OAuth app, which reads what is public and nothing more, and may ask more often than a caller
 * without a name.
 */
export const askGitHub = (
  { clientId, clientSecret, hosts }: GitHubSignIn,
  path: string,
  accept = "application/vnd.github+json"
) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const app = Buffer.from(`${clientId}:${clientSecret}`);

    return yield* http.request(
      `${hosts.api}${path}`,
      {
        method: "GET",
        headers: {
          accept,
          authorization: `Basic ${app.toString("base64")}`,
          "user-agent": "devbox-hub",
        },
      },
      ASK_MS
    );
  });

const userInfoOf = async (hosts: GitHubHosts, accessToken: string) => {
  const answered = await fetch(`${hosts.api}/user`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${accessToken}`,
      "user-agent": "devbox-hub",
    },
  })
    .then(okText)
    .catch(() => "");

  const profile = Schema.decodeUnknownOption(Profile)(answered);

  if (Option.isNone(profile)) {
    return null;
  }

  const { id, login, name, avatar_url: image } = profile.value;

  return {
    id: String(id),
    name: name ?? login,
    email: `${id}@github.invalid`,
    emailVerified: false,
    login,
    image,
  };
};

const sessionKey = (clientSecret: string) =>
  createHmac("sha256", clientSecret)
    .update("devbox hub github session")
    .digest("base64url");

/** What a GitHub user id may do on the hub, or none when it may not use it. */
export type RoleOf = (id: string) => Option.Option<Role>;

const authFor = (signIn: GitHubSignIn, roleOf: RoleOf) =>
  betterAuth({
    appName: "devbox hub",
    baseURL: signIn.origin,
    basePath: "/api/auth",
    secret: sessionKey(signIn.clientSecret),
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: "github",
            clientId: signIn.clientId,
            clientSecret: signIn.clientSecret,
            authorizationUrl: `${signIn.hosts.web}/login/oauth/authorize`,
            tokenUrl: `${signIn.hosts.web}/login/oauth/access_token`,
            scopes: ["read:user"],
            pkce: true,
            overrideUserInfo: true,
            getUserInfo: async ({ accessToken }) =>
              accessToken === undefined
                ? null
                : await userInfoOf(signIn.hosts, accessToken),
            mapProfileToUser: ({ id, login }) => ({
              githubId: String(id),
              githubLogin: String(login),
            }),
          },
        ],
      }),
    ],
    user: {
      additionalFields: {
        githubId: { type: "string", required: false },
        githubLogin: { type: "string", required: false },
      },
      validateUserInfo: ({ source }) => {
        const subject = Schema.decodeUnknownOption(Subject)(
          source.oauth?.profile
        );

        return source.oauth?.providerId === "github" &&
          Option.isSome(subject) &&
          Option.isSome(roleOf(subject.value.id))
          ? undefined
          : {
              error: "not_allowed",
              errorDescription: "This GitHub account may not use this hub.",
            };
      },
    },
    session: {
      expiresIn: SESSION_SECONDS,
      disableSessionRefresh: true,
      cookieCache: {
        enabled: true,
        maxAge: SESSION_SECONDS,
        strategy: "jwe",
        refreshCache: false,
      },
    },
    account: { storeAccountCookie: false },
    onAPIError: { errorURL: "/" },
    advanced: {
      disableOriginCheck: false,
      defaultCookieAttributes: { sameSite: "strict" },
      cookies: { oauth_state: { attributes: { sameSite: "lax" } } },
    },
  });

/** `reply` as the response a Worker or the sign-in gives. */
export const responseOf = (reply: Reply) =>
  new Response(reply.body === "" ? null : reply.body, {
    status: reply.status,
    headers: reply.headers,
  });

const webRequest = (request: Received, origin: string, pathname: string) => {
  const headers = new Headers();

  for (const name of ["cookie", "origin", "content-type"] as const) {
    const value = request.headers[name];

    if (value !== undefined) {
      headers.set(name, value);
    }
  }

  const { search } = new URL(request.url, "http://hub");

  return new Request(`${origin}${pathname}${search}`, {
    body: request.method === "GET" ? null : request.body,
    method: request.method,
    headers,
  });
};

/**
 * What the hub does before it routes a request: it says who the request is from, and nothing else
 * does. While sign-in is set up, Better Auth answers GitHub's sign-in, its callback and
 * `POST /api/logout`, and every other request goes on as signed out or as the allowlisted user its
 * session names. While it is not, the sign-in and its callback answer 503 and every other request
 * goes on as from nobody who can sign in. Any other path under /api/auth/ is not there.
 */
export type Gate = (request: Received) => Promise<Response | HubRequest>;

const askedOf = (request: Received) => {
  const { pathname } = new URL(request.url, "http://hub");
  const asked = `${request.method} ${pathname}`;

  if (asked === `POST ${SIGN_IN_PATH}` || asked === `GET ${CALLBACK_PATH}`) {
    return { asked: "auth", pathname } as const;
  }

  if (asked === `POST ${LOGOUT_PATH}`) {
    return { asked: "logout", pathname } as const;
  }

  return {
    asked: pathname.startsWith("/api/auth/") ? "nothing" : "route",
    pathname,
  } as const;
};

const NOTHING = refuse(404, "Nothing is here.");

const CROSS_SITE = refuse(
  403,
  "This request came from a page on another site."
);

const notSetUpAnswer = (request: Received) => {
  const { asked } = askedOf(request);

  if (asked === "nothing") {
    return responseOf(NOTHING);
  }

  if (asked !== "auth") {
    return { ...request, caller: { kind: "not-set-up" } } satisfies HubRequest;
  }

  return responseOf(crossSite(request) ? CROSS_SITE : refuse(503, NOT_SET_UP));
};

const notSetUpGate = (async (request) =>
  await Promise.resolve(notSetUpAnswer(request))) satisfies Gate;

const callerOf = async (
  auth: ReturnType<typeof authFor>,
  roleOf: RoleOf,
  cookie: string | undefined
) => {
  const signedOut: Caller = { kind: "signed-out" };

  if (cookie === undefined) {
    return signedOut;
  }

  const session = await auth.api
    .getSession({ headers: new Headers({ cookie }) })
    .catch(() => null);

  const githubId = session?.user.githubId;

  if (session === null || githubId === undefined || githubId === null) {
    return signedOut;
  }

  const role = roleOf(githubId);

  if (Option.isNone(role)) {
    return signedOut;
  }

  const { githubLogin, name, image } = session.user;

  const user: GitHubUser = {
    id: githubId,
    login: githubLogin ?? "",
    image: image ?? null,
    name,
  };

  return { kind: "signed-in", role: role.value, user } satisfies Caller;
};

/**
 * The gate for the hub, set up for GitHub sign-in or not. A session is a cookie sealed with a key
 * made from the OAuth app's client secret, so the hub saves no session and a new client secret ends
 * them all. While the hub runs, Better Auth also has each one in memory. It never renews it there, so
 * a copied token ends after 7 days too. The session cookies are `SameSite=Strict`. Only the OAuth
 * state cookie is `Lax`, because it has to come back on the navigation from GitHub's site. Better Auth
 * takes two accounts with one email for one person, so the hub gives each account an email made of its
 * id, and never asks GitHub for the real one. `roleOf` is asked on every request, so a change to what
 * an account may do counts at its next one.
 */
export const gateOf = (signIn: Option.Option<GitHubSignIn>, roleOf: RoleOf) => {
  if (Option.isNone(signIn)) {
    return notSetUpGate;
  }

  const { origin } = signIn.value;
  const auth = authFor(signIn.value, roleOf);

  return (async (request) => {
    const { asked, pathname } = askedOf(request);

    if (asked === "nothing") {
      return responseOf(NOTHING);
    }

    if (asked === "route") {
      return {
        ...request,
        caller: await callerOf(auth, roleOf, request.headers.cookie),
      };
    }

    if (crossSite(request)) {
      return responseOf(CROSS_SITE);
    }

    if (request.body === null) {
      return responseOf(
        refuse(413, "The hub does not read that much.", { connection: "close" })
      );
    }

    return await auth.handler(
      webRequest(
        request,
        origin,
        asked === "logout" ? "/api/auth/sign-out" : pathname
      )
    );
  }) satisfies Gate;
};
