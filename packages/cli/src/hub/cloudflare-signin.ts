import { listen } from "@devbox/machine/listen.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import { Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import {
  AGAIN,
  authorizeUrl,
  CALLBACK_PORT,
  CLOUDFLARE,
  exchange,
  makePkce,
  makeState,
  OAuthFailed,
  postForm,
  readCallback,
  redirectUri,
} from "./cloudflare-oauth.ts";
import type {
  Callback,
  Endpoints,
  OAuthTokens,
  PostForm,
} from "./cloudflare-oauth.ts";

const PAGE = {
  took: "devbox has what it needs. Go back to the terminal; you can close this tab.\n",
  refused:
    "devbox did not get a sign-in. The terminal says why; you can close this tab.\n",
};

const callbackListener = (port: number, state: string) =>
  Effect.gen(function* () {
    const { promise: arrived, resolve: arrive } =
      Promise.withResolvers<Callback>();

    let taken = false;
    yield* listen("127.0.0.1", port, (req, res) => {
      const url = req.url ?? "/";
      const { pathname } = new URL(url, "http://127.0.0.1");

      if (taken || req.method !== "GET" || pathname !== "/callback") {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("not found\n");

        return;
      }

      taken = true;
      const callback = readCallback(url, state);
      res.on("close", () => {
        arrive(callback);
      });
      res.writeHead(callback._tag === "Code" ? 200 : 400, {
        "cache-control": "no-store",
        connection: "close",
        "content-type": "text/plain; charset=utf-8",
        "referrer-policy": "no-referrer",
      });
      res.end(callback._tag === "Code" ? PAGE.took : PAGE.refused);
    }).pipe(
      Effect.mapError(
        () =>
          new OAuthFailed({
            message: `cannot listen on 127.0.0.1:${port} for Cloudflare's answer`,
            hint: `stop what uses port ${port}, then sign in again`,
          })
      )
    );

    return Effect.promise(async () => await arrived);
  });

/** Where the login talks to and how long it waits. Tests point it at a fake Cloudflare. */
export interface Flow {
  readonly endpoints: Endpoints;
  readonly port: number;
  readonly waitMs: number;
  readonly post: PostForm;
}

export const CLOUDFLARE_FLOW: Flow = {
  endpoints: CLOUDFLARE,
  port: CALLBACK_PORT,
  waitMs: 300_000,
  post: postForm,
};

/** Signs the hub in through the owner's browser, and the tokens it got. */
export const signIn = (clientId: string, flow: Flow = CLOUDFLARE_FLOW) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const pkce = makePkce();
    const state = makeState();
    const redirect = redirectUri(flow.port);

    const callback = yield* Effect.scoped(
      Effect.gen(function* () {
        const arrived = yield* callbackListener(flow.port, state);
        yield* out.line(
          "Open this address in a browser on this machine and select Authorize:"
        );
        yield* out.line();
        yield* out.line(
          `  ${authorizeUrl({ clientId, state, authorize: flow.endpoints.authorize, redirectUri: redirect, challenge: pkce.challenge })}`
        );
        yield* out.line();
        yield* out.log(
          `from another computer, forward the port first: ssh -L ${flow.port}:127.0.0.1:${flow.port} <this machine>`
        );

        return yield* arrived.pipe(Effect.timeoutOption(flow.waitMs));
      })
    );

    if (Option.isNone(callback)) {
      return yield* new OAuthFailed({
        message: `no answer from Cloudflare within ${
          flow.waitMs >= 60_000
            ? plural(Math.round(flow.waitMs / 60_000), "minute")
            : plural(Math.ceil(flow.waitMs / 1000), "second")
        }`,
        hint: AGAIN,
      });
    }

    if (callback.value._tag === "Refused") {
      return yield* new OAuthFailed({
        message: callback.value.message,
        hint: callback.value.hint,
      });
    }

    return yield* exchange(flow.post, {
      clientId,
      token: flow.endpoints.token,
      code: callback.value.code,
      verifier: pkce.verifier,
      redirectUri: redirect,
    });
  });

/** What the login hands on to be saved. */
export interface SignedIn {
  readonly clientId: string;
  readonly tokens: OAuthTokens;
  readonly account: Option.Option<string>;
  readonly zone: Option.Option<string>;
}

const ClientId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[\w.~-]{1,200}$/u))
);

/** `devbox hub cloudflare login`: signs the hub in with OAuth and hands the result to `save`. */
export const loginCommand = <E, R>(
  save: (signedIn: SignedIn) => Effect.Effect<void, E, R>,
  flow: Flow = CLOUDFLARE_FLOW
) =>
  Command.make(
    "login",
    {
      clientId: Flag.String("client-id").pipe(
        Flag.withDescription(
          "the OAuth client's ID from Manage Account > OAuth clients"
        ),
        Flag.withSchema(ClientId)
      ),
      account: Flag.String("account").pipe(
        Flag.withDescription(
          "the account ID, when the login sees more than one"
        ),
        Flag.optional
      ),
      zone: Flag.String("zone").pipe(
        Flag.withDescription("the domain, when the login sees more than one"),
        Flag.optional
      ),
    },
    ({ clientId, account, zone }) =>
      Effect.gen(function* () {
        const out = yield* Output;
        const tokens = yield* signIn(clientId, flow);
        yield* save({ clientId, tokens, account, zone });
        yield* out.success("the hub is signed in to Cloudflare");
      })
  ).pipe(
    Command.withDescription(
      "Sign the hub in to Cloudflare in a browser, with an OAuth client that uses PKCE"
    )
  );
