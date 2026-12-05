import { createHash, randomBytes } from "node:crypto";

import { DateTime, Effect, Option, Schema } from "effect";

/** What a Cloudflare OAuth login holds. None of it is ever printed or logged. */
export interface OAuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** When the access token ends, as an ISO 8601 timestamp. */
  readonly expiresAt: string;
}

export class OAuthFailed extends Schema.TaggedError<OAuthFailed>()(
  "OAuthFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

export interface Endpoints {
  readonly authorize: string;
  readonly token: string;
}

/** From https://developers.cloudflare.com/fundamentals/oauth/integrate-with-cloudflare/ */
export const CLOUDFLARE: Endpoints = {
  authorize: "https://dash.cloudflare.com/oauth2/auth",
  token: "https://dash.cloudflare.com/oauth2/token",
};

/**
 * What the hub asks Cloudflare for: zones to choose from, DNS records, tunnels and the zone's WAF
 * rules, and `offline_access` for a refresh token. The client must be registered with the same
 * scopes and with the `refresh_token` grant.
 */
export const SCOPES = [
  "zone.read",
  "dns.write",
  "argotunnel.write",
  "zone-waf.write",
  "offline_access",
] as const;

/** The one port Cloudflare sends the browser back to, so the client registers one exact address. */
export const CALLBACK_PORT = 3783;

export const redirectUri = (port: number) =>
  `http://127.0.0.1:${port}/callback`;

const randomText = () => randomBytes(32).toString("base64url");

/** The S256 challenge for a PKCE verifier (RFC 7636). */
export const challengeOf = (verifier: string) =>
  createHash("sha256").update(verifier).digest("base64url");

export interface Pkce {
  readonly verifier: string;
  readonly challenge: string;
}

/** A new verifier, 43 characters of base64url, and its challenge. */
export const makePkce = () => {
  const verifier = randomText();

  return { verifier, challenge: challengeOf(verifier) } satisfies Pkce;
};

/** The state that ties Cloudflare's answer to this login. */
export const makeState = randomText;

/** The address the owner opens to sign in. It carries the challenge, never the verifier. */
export const authorizeUrl = (request: {
  readonly authorize: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly state: string;
}) => {
  const url = new URL(request.authorize);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: request.clientId,
    redirect_uri: request.redirectUri,
    scope: SCOPES.join(" "),
    state: request.state,
    code_challenge: request.challenge,
    code_challenge_method: "S256",
  }).toString();

  return url.href;
};

const ERROR_CODE = /^[a-z_]{1,64}$/u;

const printableVendorCodeOrPlaceholder = (value: string | null | undefined) =>
  value !== null && value !== undefined && ERROR_CODE.test(value)
    ? value
    : "an unnamed error";

export type Callback =
  | { readonly _tag: "Code"; readonly code: string }
  | {
      readonly _tag: "Refused";
      readonly message: string;
      readonly hint: string;
    };

export const AGAIN = "run the login again";

/** What the browser brought back, read from the callback's path and query. */
export const readCallback = (url: string, state: string) => {
  const query = new URL(url, "http://127.0.0.1").searchParams;

  if (query.get("state") !== state) {
    return {
      _tag: "Refused",
      message:
        "the answer did not come from this login, its state does not match",
      hint: AGAIN,
    } satisfies Callback;
  }

  const error = query.get("error");

  if (error !== null) {
    return {
      _tag: "Refused",
      message: `Cloudflare did not sign the hub in: ${printableVendorCodeOrPlaceholder(error)}`,
      hint:
        error === "access_denied"
          ? `${AGAIN} and select Authorize`
          : "check the client's redirect URL and scopes in the Cloudflare dashboard",
    } satisfies Callback;
  }

  const code = query.get("code");

  if (code === null || code === "") {
    return {
      _tag: "Refused",
      message: "Cloudflare's answer has no code",
      hint: AGAIN,
    } satisfies Callback;
  }

  return { _tag: "Code", code } satisfies Callback;
};

const ASSUMED_SECONDS = 300;

const TokenAnswer = Schema.fromJsonString(
  Schema.Struct({
    access_token: Schema.NonEmptyString,
    token_type: Schema.String,
    expires_in: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
    refresh_token: Schema.optional(Schema.NonEmptyString),
  })
);

/**
 * The tokens in a token endpoint's answer, given the time it came. A renewal that brings no new
 * refresh token keeps `refreshToken`. None when the answer is not a bearer token with one.
 *
 * Cloudflare's documentation does not say how long an access token lasts. When an answer names no
 * lifetime, the token is taken to end after five minutes, so the login is renewed then rather than
 * used past its end.
 */
export const parseTokens = (body: string, now: number, refreshToken?: string) =>
  Option.flatMap(Schema.decodeUnknownOption(TokenAnswer)(body), (answer) => {
    const refresh = answer.refresh_token ?? refreshToken;

    if (answer.token_type.toLowerCase() !== "bearer" || refresh === undefined) {
      return Option.none();
    }

    const seconds = answer.expires_in ?? ASSUMED_SECONDS;

    return Option.some({
      accessToken: answer.access_token,
      refreshToken: refresh,
      expiresAt: new Date(now + seconds * 1000).toISOString(),
    } satisfies OAuthTokens);
  });

export interface Answer {
  readonly status: number;
  readonly body: string;
}

/** Sends a form to a token endpoint. The one function that talks to Cloudflare, so tests replace it. */
export type PostForm = (
  url: string,
  form: Readonly<Record<string, string>>
) => Effect.Effect<Answer, OAuthFailed>;

const MAX_ANSWER = 65_536;

export const postForm: PostForm = (url, form) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { accept: "application/json" },
        body: new URLSearchParams(form),
        redirect: "manual",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });

      const body = await response.text();

      return {
        status: response.status,
        body: body.length > MAX_ANSWER ? "" : body,
      };
    },
    catch: () =>
      new OAuthFailed({
        message: `cannot reach ${new URL(url).host}`,
        hint: "check this machine's internet connection",
      }),
  });

const ErrorAnswer = Schema.fromJsonString(
  Schema.Struct({ error: Schema.String })
);

const refusal = (body: string) =>
  printableVendorCodeOrPlaceholder(
    Option.getOrUndefined(Schema.decodeUnknownOption(ErrorAnswer)(body))?.error
  );

const tokensFrom = (
  answer: Answer,
  failed: { readonly refused: string; readonly hint: string },
  refreshToken?: string
) =>
  Effect.gen(function* () {
    if (answer.status < 200 || answer.status > 299) {
      return yield* new OAuthFailed({
        message: `${failed.refused} (${answer.status}, ${refusal(answer.body)})`,
        hint: failed.hint,
      });
    }

    const now = DateTime.toEpochMillis(yield* DateTime.now);

    return yield* Option.match(parseTokens(answer.body, now, refreshToken), {
      onNone: () =>
        Effect.fail(
          new OAuthFailed({
            message:
              "Cloudflare's token answer is not a bearer token with a refresh token",
            hint: "give the OAuth client the refresh_token grant, then sign in again",
          })
        ),
      onSome: Effect.succeed,
    });
  });

/** Trades the code from the callback, with the verifier only this login knows, for tokens. */
export const exchange = (
  post: PostForm,
  request: {
    readonly token: string;
    readonly clientId: string;
    readonly code: string;
    readonly verifier: string;
    readonly redirectUri: string;
  }
) =>
  Effect.flatMap(
    post(request.token, {
      grant_type: "authorization_code",
      code: request.code,
      redirect_uri: request.redirectUri,
      client_id: request.clientId,
      code_verifier: request.verifier,
    }),
    (answer) =>
      tokensFrom(answer, {
        refused: "Cloudflare did not take the sign-in code",
        hint: AGAIN,
      })
  );

/** New tokens for a login close to its end. A refusal means the owner signs in again. */
export const renew = (
  post: PostForm,
  login: { readonly clientId: string; readonly refreshToken: string },
  token = CLOUDFLARE.token
) =>
  Effect.flatMap(
    post(token, {
      grant_type: "refresh_token",
      refresh_token: login.refreshToken,
      client_id: login.clientId,
    }),
    (answer) =>
      tokensFrom(
        answer,
        {
          refused: "Cloudflare refused to renew the hub's login",
          hint: `sign in again with \`devbox hub cloudflare login --client-id ${login.clientId}\``,
        },
        login.refreshToken
      )
  );
