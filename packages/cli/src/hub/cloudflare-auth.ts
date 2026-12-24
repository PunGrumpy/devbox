import { Clock, Effect, Option, Schema, Semaphore } from "effect";

import { postForm, renew } from "./cloudflare-oauth.ts";
import type { PostForm } from "./cloudflare-oauth.ts";
import { HubStore } from "./store.ts";

export interface OAuthLogin {
  readonly kind: "oauth";
  readonly clientId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  /** When the access token ends, as an ISO 8601 timestamp. */
  readonly expiresAt: string;
}

export type CloudflareLogin =
  | { readonly kind: "token"; readonly token: string }
  | OAuthLogin;

export interface CloudflareAccount {
  readonly login: CloudflareLogin;
  readonly accountId: string;
  readonly zoneId: string;
  /** The domain, for example `example.com`. */
  readonly zone: string;
}

/** Cloudflare refused, did not answer, or its login cannot be read. The message never holds a secret. */
export class CloudflareFailed extends Schema.TaggedError<CloudflareFailed>()(
  "CloudflareFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const Login = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("token"), token: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("oauth"),
    clientId: Schema.String,
    accessToken: Schema.String,
    refreshToken: Schema.String,
    expiresAt: Schema.String,
  }),
]);

const Saved = Schema.fromJsonString(
  Schema.Struct({
    login: Login,
    accountId: Schema.String,
    zoneId: Schema.String,
    zone: Schema.String,
  })
);

/** The saved login, or none when there is none or the file does not hold one. */
export const loadCloudflare = Effect.gen(function* () {
  const text = yield* (yield* HubStore).get("cloudflare");

  return Option.flatMap(text, (t) => {
    const saved: Option.Option<CloudflareAccount> =
      Schema.decodeUnknownOption(Saved)(t);

    return saved;
  });
});

const asCloudflareFailed = ({ message }: { readonly message: string }) =>
  new CloudflareFailed({ message });

const writing = Semaphore.makeUnsafe(1);

const write = (account: CloudflareAccount) =>
  Effect.gen(function* () {
    yield* (yield* HubStore).put(
      "cloudflare",
      `${JSON.stringify(account, null, 2)}\n`
    );
  }).pipe(Effect.mapError(asCloudflareFailed));

/** Writes the login for this user alone, so no reader ever sees a half written or open file. */
export const saveCloudflare = (account: CloudflareAccount) =>
  writing.withPermits(1)(write(account));

/** Deletes the saved login. Whether there was one to delete. */
export const forgetCloudflare = writing.withPermits(1)(
  Effect.gen(function* () {
    return yield* (yield* HubStore).remove("cloudflare");
  }).pipe(Effect.mapError(asCloudflareFailed))
);

const writeInPlaceOf = (login: OAuthLogin, account: CloudflareAccount) =>
  writing.withPermits(1)(
    Effect.gen(function* () {
      const isStillSaved = Option.exists(
        yield* loadCloudflare,
        (saved) =>
          saved.login.kind === "oauth" &&
          saved.login.refreshToken === login.refreshToken
      );

      if (isStillSaved) {
        yield* write(account);
      }
    })
  );

const RENEW_BEFORE_MS = 5 * 60 * 1000;

const fresh = (login: OAuthLogin, now: number) =>
  Date.parse(login.expiresAt) - now > RENEW_BEFORE_MS;

const renewing = Semaphore.makeUnsafe(1);

/**
 * The bearer to call Cloudflare with. An OAuth login close to its end is renewed with `post` and
 * saved first, unless another login took its place or it was forgotten in the meantime. The login is
 * written once before it is renewed too, since a refresh token may work only once and a disk that
 * takes no write would lose the new one. A refusal says to sign in again, and never holds a token.
 */
export const bearerOf = (
  account: CloudflareAccount,
  post: PostForm = postForm
) =>
  Effect.gen(function* () {
    const { login } = account;

    if (login.kind === "token") {
      return login.token;
    }

    if (fresh(login, yield* Clock.currentTimeMillis)) {
      return login.accessToken;
    }

    return yield* renewing.withPermits(1)(
      Effect.gen(function* () {
        const saved = Option.getOrElse(yield* loadCloudflare, () => account);

        const current = saved.login;

        if (current.kind === "token") {
          return current.token;
        }

        if (fresh(current, yield* Clock.currentTimeMillis)) {
          return current.accessToken;
        }

        yield* writeInPlaceOf(current, saved);

        const tokens = yield* renew(post, current).pipe(
          Effect.mapError(
            (error) =>
              new CloudflareFailed({
                message:
                  error.hint === undefined
                    ? error.message
                    : `${error.message}; ${error.hint}`,
              })
          )
        );

        yield* writeInPlaceOf(current, {
          ...saved,
          login: { ...current, ...tokens },
        });

        return tokens.accessToken;
      })
    );
  });
