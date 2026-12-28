import { createHmac } from "node:crypto";

import { Http } from "@devbox/machine/http.ts";
import { Effect, Option, Result, Schema } from "effect";

import { crossSite, NOT_SET_UP, refuse } from "./login.ts";
import type {
  Caller,
  GitHubUser,
  HubRequest,
  Received,
  Reply,
  Standing,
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
  /** The origin the browser opens the hub at, which the OAuth app's callback URL starts with. */
  readonly origin: string;
  readonly hosts: GitHubHosts;
}

/** The settings both hub forms read GitHub sign-in from. */
export interface GitHubSettings {
  /** Who owns a hub that has no owner yet, by numeric GitHub user id. */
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

const closedBecause = (why: string) =>
  `Nobody can sign in to the hub page until GitHub sign-in is set up: ${why}`;

const notSetUp = (why: string) =>
  Result.fail(closedBecause(why)) satisfies Result.Result<never, string>;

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
 * `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_URL` are all valid, and `HUB_GITHUB_URL` and
 * `HUB_GITHUB_API_URL` are both valid or both unset. The reason never holds the client secret.
 */
export const githubSignInOf = (settings: GitHubSettings) =>
  Result.flatMap(appOf(settings), (app) =>
    Result.map(
      hostsOf(settings),
      (hosts) => ({ ...app, hosts }) satisfies GitHubSignIn
    )
  );

/** The accounts `HUB_GITHUB_USERS` names, or what is wrong with it. */
export const ownersNamedIn = ({ HUB_GITHUB_USERS = "" }: GitHubSettings) => {
  const listed = HUB_GITHUB_USERS.split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");

  return listed.every((id) => USER_ID.test(id))
    ? Result.succeed(new Set(listed))
    : Result.fail(
        "HUB_GITHUB_USERS takes numeric GitHub user ids, separated by commas"
      );
};

/** What the hub logs at its start about who can sign in, or none when all is well. */
export const signInTrouble = (
  signIn: ReturnType<typeof githubSignInOf>,
  named: ReturnType<typeof ownersNamedIn>,
  isOwned: Option.Option<boolean>
) => {
  if (Result.isFailure(signIn)) {
    return Option.some(signIn.failure);
  }

  if (Option.isNone(isOwned)) {
    return Option.some(
      "The hub could not read who may use it, so nobody can sign in to its page until it can. Its disk may be full."
    );
  }

  if (Result.isFailure(named)) {
    return Option.some(
      isOwned.value
        ? `${named.failure}, so the hub made nobody in it an owner`
        : closedBecause(named.failure)
    );
  }

  return isOwned.value
    ? Option.none()
    : Option.some(
        closedBecause(
          "the hub has no owner, so set HUB_GITHUB_USERS to the numeric GitHub user ids of its owners"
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
 * GitHub's answer to a GET of `path`, or none in time. It asks as the OAuth app, which reads only
 * what is public and may ask more often than a caller without a name.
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

const Addresses = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({ email: Schema.String, verified: Schema.Boolean })
  )
);

const saidOf = async (hosts: GitHubHosts, path: string, accessToken: string) =>
  await fetch(`${hosts.api}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${accessToken}`,
      "user-agent": "devbox-hub",
    },
    signal: AbortSignal.timeout(ASK_MS),
  })
    .then(okText)
    .catch(() => "");

const verifiedOf = async (hosts: GitHubHosts, accessToken: string) =>
  Option.map(
    Schema.decodeUnknownOption(Addresses)(
      await saidOf(hosts, "/user/emails?per_page=100", accessToken)
    ),
    (addresses) =>
      addresses.flatMap(({ email, verified }) => (verified ? [email] : []))
  );

const userInfoOf = async (
  { hosts }: GitHubSignIn,
  members: Members,
  accessToken: string
) => {
  const profile = Schema.decodeUnknownOption(Profile)(
    await saidOf(hosts, "/user", accessToken)
  );

  if (Option.isNone(profile)) {
    return null;
  }

  const { id, login, name, avatar_url: image } = profile.value;

  const addresses = members.needsAddresses()
    ? await verifiedOf(hosts, accessToken)
    : Option.none();

  if (!members.arrive({ login, id: String(id) }, addresses)) {
    return null;
  }

  return {
    id: String(id),
    name: name ?? login,
    email: `${id}@github.invalid`,
    emailVerified: false,
    login,
    image,
  };
};

const sessionKey = ({ clientSecret, hosts }: GitHubSignIn) =>
  createHmac("sha256", clientSecret)
    .update(`devbox hub github session ${hosts.web}`)
    .digest("base64url");

/** What the gate asks of the people the hub keeps. */
export interface Members {
  /** What a GitHub user id may do on the hub, or none when it may not use it. */
  readonly roleOf: (id: string) => Option.Option<Role>;
  /** Whether the hub has an owner. Nothing when it cannot read who may use it. */
  readonly isOwned: () => Option.Option<boolean>;
  /** Whether an invite is open that a GitHub user id may take. */
  readonly isInvited: (id: string) => boolean;
  /** Whether anybody with a GitHub account may ask to join. */
  readonly takesRequests: () => boolean;
  /** Whether the allow list names an email or a domain, so a sign-in has to ask for addresses. */
  readonly needsAddresses: () => boolean;
  /**
   * Settles by the allow list whether `user`, who signs in, is a person here. `addresses` are those
   * GitHub says are theirs and verified, or none when it did not say. False when it turns on them and
   * GitHub did not say, so nobody signs in by what was true before.
   */
  readonly arrive: (
    user: Pick<GitHubUser, "id" | "login">,
    addresses: Option.Option<readonly string[]>
  ) => boolean;
  /** How somebody with no role stands with asking to join. */
  readonly standingOf: (id: string) => Standing;
}

const mayComeIn = ({ isInvited, roleOf, takesRequests }: Members, id: string) =>
  Option.isSome(roleOf(id)) || isInvited(id) || takesRequests();

const authFor = async (signIn: GitHubSignIn, members: Members) => {
  const [{ betterAuth }, { genericOAuth }] = await Promise.all([
    import("better-auth"),
    import("better-auth/plugins"),
  ]);

  return betterAuth({
    appName: "devbox hub",
    baseURL: signIn.origin,
    basePath: "/api/auth",
    secret: sessionKey(signIn),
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
                : await userInfoOf(signIn, members, accessToken),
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
          mayComeIn(members, subject.value.id)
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
};

/** `reply` as the response a Worker or the sign-in gives. */
export const responseOf = (reply: Reply) =>
  new Response(reply.body === "" ? null : reply.body, {
    status: reply.status,
    headers: reply.headers,
  });

const Starting = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

const startOf = (body: string | null, { needsAddresses }: Members) =>
  Option.match(Schema.decodeUnknownOption(Starting)(body), {
    onNone: () => body,
    onSome: (sent) =>
      JSON.stringify({
        ...sent,
        scopes: needsAddresses() ? ["user:email"] : [],
      }),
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
 * does. While sign-in is set up and the hub has an owner, Better Auth answers GitHub's sign-in, its
 * callback and `POST /api/logout`, and every other request goes on as signed out or as the person its
 * session names. Until then the sign-in and its callback answer 503 and every other request goes on
 * as from nobody who can sign in. Any other path under /api/auth/ is not there.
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
  loadAuth: () => ReturnType<typeof authFor>,
  { isOwned, roleOf, standingOf }: Members,
  cookie: string | undefined
) => {
  const signedOut: Caller = { kind: "signed-out" };

  if (cookie === undefined) {
    return signedOut;
  }

  const auth = await loadAuth();

  const session = await auth.api
    .getSession({ headers: new Headers({ cookie }) })
    .catch(() => null);

  const githubId = session?.user.githubId;

  if (session === null || githubId === undefined || githubId === null) {
    return signedOut;
  }

  const role = roleOf(githubId);

  if (Option.isNone(role) && Option.isNone(isOwned())) {
    return signedOut;
  }

  const { githubLogin, name, image } = session.user;

  const user: GitHubUser = {
    id: githubId,
    login: githubLogin ?? "",
    image: image ?? null,
    name,
  };

  return Option.match(role, {
    onNone: () =>
      ({ user, kind: "guest", request: standingOf(githubId) }) satisfies Caller,
    onSome: (held) =>
      ({ kind: "signed-in", role: held, user }) satisfies Caller,
  });
};

/**
 * The gate for the hub, set up for GitHub sign-in or not. A session is a cookie sealed with a key
 * made from the OAuth app's client secret, so the hub saves no session and a new client secret ends
 * them all. While the hub runs, Better Auth also has each one in memory. It never renews it there, so
 * a copied token ends after 7 days too. The session cookies are `SameSite=Strict`. Only the OAuth
 * state cookie is `Lax`, because it has to come back on the navigation from GitHub's site. Better Auth
 * takes two accounts with one email for one person, so the hub gives each account an email made of its
 * id. It asks GitHub for the real ones only while the allow list names an email or a domain, holds
 * them against the list and keeps none. The hub says which scopes a sign-in asks for, whatever the page
 * sent. `members` is asked on every request, so a change to what an account may do counts at its next
 * one. An account with no role signs in only while an invite is open that it may take, or the hub takes
 * requests to join, and is then a guest.
 */
export const gateOf = (
  signIn: Option.Option<GitHubSignIn>,
  members: Members
) => {
  if (Option.isNone(signIn)) {
    return notSetUpGate;
  }

  const { origin } = signIn.value;
  let auth: ReturnType<typeof authFor> | undefined;

  const loadAuth = async () => {
    auth ??= authFor(signIn.value, members);

    return await auth;
  };

  return (async (request) => {
    if (!Option.getOrElse(members.isOwned(), () => true)) {
      return notSetUpAnswer(request);
    }

    const { asked, pathname } = askedOf(request);

    if (asked === "nothing") {
      return responseOf(NOTHING);
    }

    if (asked === "route") {
      return {
        ...request,
        caller: await callerOf(loadAuth, members, request.headers.cookie),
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

    const { handler } = await loadAuth();

    const sent =
      pathname === SIGN_IN_PATH
        ? { ...request, body: startOf(request.body, members) }
        : request;

    return await handler(
      webRequest(
        sent,
        origin,
        asked === "logout" ? "/api/auth/sign-out" : pathname
      )
    );
  }) satisfies Gate;
};
