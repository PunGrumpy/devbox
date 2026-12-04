import { createHmac } from "node:crypto";

import { betterAuth } from "better-auth";
import { genericOAuth } from "better-auth/plugins";
import { Option, Result, Schema } from "effect";

import { crossSite, refuse } from "./login.ts";
import type { GitHubUser, HubRequest, Reply } from "./login.ts";

/** What the hub needs to sign the page in with GitHub. */
export interface GitHubSignIn {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Numeric GitHub user ids, the only accounts that get a session. */
  readonly users: ReadonlySet<string>;
  /** The origin the browser opens the hub at, which the OAuth app's callback URL starts with. */
  readonly origin: string;
}

export interface GitHubSettings {
  readonly HUB_GITHUB_USERS?: string;
  readonly GITHUB_CLIENT_ID?: string;
  readonly GITHUB_CLIENT_SECRET?: string;
  readonly HUB_URL?: string;
}

/** Where GitHub signs people in and where its API answers. */
export interface GitHubHosts {
  readonly web: string;
  readonly api: string;
}

export const GITHUB: GitHubHosts = {
  web: "https://github.com",
  api: "https://api.github.com",
};

const USER_ID = /^[1-9]\d{0,19}$/u;

const originOf = (url: string) => {
  if (!URL.canParse(url)) {
    return;
  }

  const parsed = new URL(url);

  return parsed.protocol === "https:" || parsed.protocol === "http:"
    ? parsed.origin
    : undefined;
};

const off = (why: string) =>
  Result.fail(`GitHub sign-in is off: ${why}`) satisfies Result.Result<
    never,
    string
  >;

/**
 * GitHub sign-in as the settings describe it, none without `HUB_GITHUB_USERS`, or why the
 * settings do not add up. Sign-in is never open to any GitHub account.
 */
export const githubSignInOf = (settings: GitHubSettings) => {
  const listed = (settings.HUB_GITHUB_USERS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");

  if (listed.length === 0) {
    return Result.succeed(Option.none<GitHubSignIn>());
  }

  if (!listed.every((id) => USER_ID.test(id))) {
    return off(
      "HUB_GITHUB_USERS takes numeric GitHub user ids, separated by commas"
    );
  }

  const clientId = settings.GITHUB_CLIENT_ID?.trim() ?? "";
  const clientSecret = settings.GITHUB_CLIENT_SECRET?.trim() ?? "";

  if (clientId === "" || clientSecret === "") {
    return off("set both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET");
  }

  const origin = originOf(settings.HUB_URL?.trim() ?? "");

  if (origin === undefined) {
    return off("set HUB_URL to the address the page is opened at");
  }

  return Result.succeed(
    Option.some<GitHubSignIn>({
      clientId,
      clientSecret,
      origin,
      users: new Set(listed),
    })
  );
};

/** Where the page asks Better Auth for GitHub's sign-in address. */
export const SIGN_IN_PATH = "/api/auth/sign-in/social";

/** The path GitHub sends the browser back to, which the OAuth app's callback URL names. */
export const CALLBACK_PATH = "/api/auth/callback/github";

const LOGOUT_PATH = "/api/logout";

const ANSWERED: ReadonlySet<string> = new Set([
  `POST ${SIGN_IN_PATH}`,
  `GET ${CALLBACK_PATH}`,
  `POST ${LOGOUT_PATH}`,
]);

const SESSION_SECONDS = 7 * 24 * 60 * 60;

const Profile = Schema.Struct({
  id: Schema.Number,
  login: Schema.String,
  name: Schema.NullOr(Schema.String),
  email: Schema.NullOr(Schema.String),
  avatar_url: Schema.String,
});

const Emails = Schema.Array(
  Schema.Struct({
    email: Schema.String,
    primary: Schema.Boolean,
    verified: Schema.Boolean,
  })
);

const Subject = Schema.Struct({ id: Schema.String });

const asJson = async (response: Response) =>
  response.ok ? await response.json() : null;

const userInfoOf = async (hosts: GitHubHosts, accessToken: string) => {
  const get = async (pathname: string) =>
    await fetch(`${hosts.api}${pathname}`, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${accessToken}`,
        "user-agent": "devbox-hub",
      },
    }).then(asJson);

  const profile = Schema.decodeUnknownOption(Profile)(await get("/user"));

  if (Option.isNone(profile)) {
    return null;
  }

  const emails = Option.getOrElse(
    Schema.decodeUnknownOption(Emails)(await get("/user/emails")),
    () => []
  );

  const { id, login, name, email, avatar_url: image } = profile.value;
  const primary = emails.find((e) => e.primary) ?? emails[0];
  const address = email ?? primary?.email;

  return {
    id: String(id),
    name: name ?? login,
    email: address,
    emailVerified: emails.some((e) => e.email === address && e.verified),
    login,
    image,
  };
};

const sessionSecret = (token: string) =>
  createHmac("sha256", token)
    .update("devbox hub github session")
    .digest("base64url");

const authFor = (signIn: GitHubSignIn, token: string, hosts: GitHubHosts) =>
  betterAuth({
    appName: "devbox hub",
    baseURL: signIn.origin,
    basePath: "/api/auth",
    secret: sessionSecret(token),
    telemetry: { enabled: false },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: "github",
            clientId: signIn.clientId,
            clientSecret: signIn.clientSecret,
            authorizationUrl: `${hosts.web}/login/oauth/authorize`,
            tokenUrl: `${hosts.web}/login/oauth/access_token`,
            scopes: ["read:user", "user:email"],
            pkce: true,
            getUserInfo: async ({ accessToken }) =>
              accessToken === undefined
                ? null
                : await userInfoOf(hosts, accessToken),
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
          signIn.users.has(subject.value.id)
          ? undefined
          : {
              error: "not_allowed",
              errorDescription: "This GitHub account may not use this hub.",
            };
      },
    },
    session: {
      expiresIn: SESSION_SECONDS,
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
      defaultCookieAttributes: { sameSite: "strict" },
      cookies: { oauth_state: { attributes: { sameSite: "lax" } } },
    },
  });

const responseOf = (reply: Reply) =>
  new Response(reply.body === "" ? null : reply.body, {
    status: reply.status,
    headers: reply.headers,
  });

const webRequest = (request: HubRequest, origin: string, pathname: string) => {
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

const isApi = (pathname: string) =>
  pathname === "/api" || pathname.startsWith("/api/");

/**
 * What the hub does before it routes a request: Better Auth answers GitHub's sign-in, its
 * callback and, while GitHub sign-in is on, `POST /api/logout`. Every other request under /api/
 * goes on with the GitHub user its session cookie names, or with none.
 */
export type Gate = (request: HubRequest) => Promise<Response | HubRequest>;

const passThrough = (async (request) =>
  await Promise.resolve(request)) satisfies Gate;

/**
 * The gate for GitHub sign-in. Its session is a cookie sealed with a key made from the hub token,
 * so the hub keeps no sessions and a new token ends them all. The session cookies are
 * `SameSite=Strict`. Only the OAuth state cookie is `Lax`, because it has to come back on the
 * navigation from GitHub's site.
 */
export const gateOf = (
  signIn: Option.Option<GitHubSignIn>,
  token: string | null,
  hosts: GitHubHosts = GITHUB
) => {
  if (Option.isNone(signIn) || token === null || token === "") {
    return passThrough;
  }

  const { users, origin } = signIn.value;
  const auth = authFor(signIn.value, token, hosts);

  const userOf = async (cookie: string | undefined) => {
    if (cookie === undefined) {
      return null;
    }

    const session = await auth.api
      .getSession({ headers: new Headers({ cookie }) })
      .catch(() => null);

    if (session === null) {
      return null;
    }

    const { githubId, githubLogin, name, image } = session.user;

    if (githubId === undefined || githubId === null || !users.has(githubId)) {
      return null;
    }

    const user: GitHubUser = {
      id: githubId,
      login: githubLogin ?? "",
      image: image ?? null,
      name,
    };

    return user;
  };

  return (async (request) => {
    const { method } = request;
    const { pathname } = new URL(request.url, "http://hub");

    if (!isApi(pathname)) {
      return request;
    }

    const answered = ANSWERED.has(`${method} ${pathname}`);

    if (pathname.startsWith("/api/auth/") && !answered) {
      return responseOf(refuse(404, "Nothing is here."));
    }

    if (!answered) {
      return {
        ...request,
        github: { user: await userOf(request.headers.cookie) },
      };
    }

    if (crossSite(request)) {
      return responseOf(
        refuse(403, "This request came from a page on another site.")
      );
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
        pathname === LOGOUT_PATH ? "/api/auth/sign-out" : pathname
      )
    );
  }) satisfies Gate;
};
