import { createHash } from "node:crypto";

import { HubUrl } from "@devbox/machine/config.ts";
import {
  daemonConfigFile,
  daemonJoinFile,
  daemonTradedFile,
  daemonUnloadedFile,
} from "@devbox/machine/daemon-config.ts";
import { Output } from "@devbox/machine/output.ts";
import { Effect, FileSystem, Option, Redacted, Schema } from "effect";

import { readToken, tradeCode, writeSecret } from "./dial.ts";
import { sameOrigin } from "./leave.ts";
import {
  aloneWithSettings,
  hubNamedIn,
  markUnloaded,
  SettingsJson,
  settingsText,
} from "./settings.ts";
import { ServiceError, settleFile } from "./unit.ts";
import type { Places } from "./unit.ts";

const Traded = Schema.fromJsonString(
  Schema.Struct({
    hub: HubUrl,
    codeSha256: Schema.String,
    tokenSha256: Schema.String,
  })
);

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("base64url");

/** The join token devboxd holds, the hub it came from, and the code it was traded for, where known. */
export interface Held {
  readonly token: Option.Option<string>;
  readonly hub: Option.Option<string>;
  readonly codeHash: Option.Option<string>;
}

/**
 * What devboxd holds now. The record beside the token says which hub gave it, and for a token from
 * before there was a record, `daemon.json` does. A record that is not this token's, as a run killed
 * between the two writes leaves, means nothing says which hub gave it.
 */
export const heldJoin = ({ etc, state }: Places) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const token = yield* readToken(daemonJoinFile(state));

    const text = yield* fs.readFileString(daemonTradedFile(state)).pipe(
      Effect.asSome,
      Effect.catchIf(
        ({ reason }) => reason._tag === "NotFound",
        () => Effect.succeedNone
      ),
      Effect.orElseSucceed(() => Option.some(""))
    );

    const traded = Option.filter(
      Option.flatMap(text, Schema.decodeUnknownOption(Traded)),
      ({ tokenSha256 }) =>
        Option.exists(token, (held) => sha256(held) === tokenSha256)
    );

    const held: Held = {
      token,
      hub: Option.isNone(text)
        ? yield* hubNamedIn(etc)
        : Option.map(traded, ({ hub }) => hub),
      codeHash: Option.map(traded, ({ codeSha256 }) => codeSha256),
    };

    return held;
  });

/** Whether the token `held` is known to come from `hub`. */
export const isFrom = (held: Held, hub: string) =>
  Option.exists(held.hub, (url) => sameOrigin(url, hub));

const unwritten = (file: string) =>
  new ServiceError({
    message: `the hub took the code, and devboxd cannot write ${file}`,
    hint: "make that directory one root can write, then run this again with a new code for this machine from the hub's page",
  });

interface Joining {
  readonly hub: string;
  readonly code: Redacted.Redacted;
  readonly held: Held;
  readonly state: string;
}

/**
 * Trades `code` for this machine's join token and keeps it, unless the token devboxd holds is the
 * one this very code gave, so the same command twice spends no code. It names the token it holds as
 * the one to replace only to the hub that gave it. The record is written before the token, so a token
 * that is there always has its own. Gives whether the token changed.
 */
export const settleJoin = ({ hub, code, held, state }: Joining) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const value = Redacted.value(code);
    const fromThisHub = isFrom(held, hub);

    if (
      fromThisHub &&
      Option.exists(held.codeHash, (hash) => hash === sha256(value))
    ) {
      yield* out.log(`this code already joined the hub at ${hub}`);

      return false;
    }

    const { name, token } = yield* tradeCode(
      hub,
      value,
      Option.filter(held.token, () => fromThisHub)
    );

    const record = Schema.encodeSync(Traded)({
      hub,
      codeSha256: sha256(value),
      tokenSha256: sha256(token),
    });

    yield* markUnloaded(state).pipe(
      Effect.mapError(() => unwritten(daemonUnloadedFile(state))),
      Effect.andThen(
        writeSecret(daemonTradedFile(state), record).pipe(
          Effect.mapError(() => unwritten(daemonTradedFile(state)))
        )
      ),
      Effect.andThen(
        writeSecret(daemonJoinFile(state), token).pipe(
          Effect.mapError(() => unwritten(daemonJoinFile(state)))
        )
      ),
      Effect.uninterruptible
    );
    yield* out.log(`joined the hub at ${hub} as ${name}`);

    return true;
  });

/**
 * Drops `key` from the keys `daemon.json` trusts as the file holds them now, so a key an `enroll`
 * wrote since devboxd started stays. When it was the last, deletes the join token, so devboxd dials
 * no hub again, unless an `enroll` that has yet to write its settings saved it for another hub.
 * Gives the keys left, or none when it could not, as while an `enroll` runs. Every other setting
 * stays as the file had it.
 */
export const dropTrust = ({ etc, state }: Places, key: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = daemonConfigFile(etc);
    const text = yield* fs.readFileString(file);
    const config = yield* Schema.decodeUnknownEffect(SettingsJson)(text);
    const { hub } = yield* heldJoin({ etc, state });
    const left = config.trust.filter((trusted) => trusted !== key);

    yield* settleFile(file, settingsText({ ...config, trust: left }), 0o600);

    const forAnother = Option.exists(
      hub,
      (url) => !sameOrigin(url, config.hubUrl)
    );

    if (config.trust.length > 0 && left.length === 0 && !forAnother) {
      yield* fs.remove(daemonJoinFile(state), { force: true });
    }

    return left;
  }).pipe(aloneWithSettings, Effect.option);
