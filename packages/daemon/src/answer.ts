import path from "node:path";

import type { Host } from "@devbox/machine/host.ts";
import {
  fingerprint,
  handOut,
  isRootOp,
  LOG_UNWRITTEN,
  newNonce,
  NOT_TRUSTED,
  notAllowed,
  notDone,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import type { Challenges, RootOp } from "@devbox/machine/signed.ts";
import type { Down, Up } from "@devbox/machine/wire.ts";
import { Clock, DateTime, Effect, FileSystem, Option, Result } from "effect";

import { opOf } from "./ops.ts";
import type { Body } from "./ops.ts";
import { MAX_BODY_BYTES } from "./spoke.ts";
import { daemonLogDir } from "./unit.ts";

/** Where devboxd records every op a hub asked of it, under the machine's `/`. */
export const actionLogFile = (rootDir: string) =>
  path.join(daemonLogDir(rootDir), "actions.log");

/** What devboxd answers, with 401, to a request that carries no signature. */
export const NOT_SIGNED = "the request is not signed";

const TOO_LONG = "a signed request is not that long";

interface Said {
  readonly status: number;
  readonly body: Body;
}

type Entry =
  | {
      readonly event: "asked";
      readonly params: unknown;
    }
  | {
      readonly event: "answered";
      readonly status: number;
      readonly said: string;
    }
  | { readonly event: "refused"; readonly status: number; readonly why: string }
  | { readonly event: "after"; readonly said: string };

const record = (
  file: string,
  asked: { readonly op: string; readonly key: string },
  entry: Entry
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const at = DateTime.formatIso(yield* DateTime.now);

    yield* fs.makeDirectory(path.dirname(file), {
      recursive: true,
      mode: 0o700,
    });
    yield* fs.writeFileString(
      file,
      `${JSON.stringify({ at, ...asked, ...entry })}\n`,
      { flag: "a", mode: 0o600 }
    );
  });

/** What this machine lets a hub ask of it, and where it records what was asked. */
export interface Allowing {
  readonly trust: readonly string[];
  readonly ops: readonly RootOp[];
  readonly log: string;
}

const said = (status: number, error: string) =>
  ({ status, body: { error } }) satisfies Said;

/**
 * devboxd's answer to each frame the hub sends. A challenge gets a nonce. A request gets 401
 * unless a signature that matches answers a nonce handed out in the last minute, and 403 unless
 * that signature is by a key in `trust`. A trusted request for an op the table does not hold gets
 * 404, and one this machine does not allow 403. Its parameters are parsed next, and a request
 * that gets this far is in the action log, as is its refusal. An op runs only once the line that
 * asks for it is written, and its outcome is written after it. Each line of the log, readable by
 * root alone in a directory only root opens, says when, the op, the fingerprint of the key that
 * signed for it, and what happened.
 */
export const answerer = ({ trust, ops, log }: Allowing) => {
  let challenges: Challenges = new Map();

  const take = (down: Extract<Down, { readonly ask: "do" }>) =>
    Effect.gen(function* () {
      if (new TextEncoder().encode(down.body).length > MAX_BODY_BYTES) {
        return said(413, TOO_LONG);
      }

      if (down.signature === "") {
        return said(401, NOT_SIGNED);
      }

      const now = yield* Clock.currentTimeMillis;
      const verdict = verifyRequest(down, trust, now, challenges);

      if (!verdict.ok) {
        return said(verdict.why === NOT_TRUSTED ? 403 : 401, verdict.why);
      }

      ({ challenges } = verdict);
      const asked = { op: verdict.do, key: fingerprint(verdict.key) };

      const refused = (status: number, why: string) =>
        record(log, asked, { event: "refused", status, why }).pipe(
          Effect.ignore,
          Effect.as(said(status, why))
        );

      if (!isRootOp(verdict.do)) {
        return yield* refused(404, notDone(verdict.do));
      }

      if (!ops.includes(verdict.do)) {
        return yield* refused(403, notAllowed(verdict.do));
      }

      const op = opOf(verdict.do, verdict.fields);

      if (Result.isFailure(op)) {
        return yield* refused(400, op.failure);
      }

      const written = yield* record(log, asked, {
        event: "asked",
        params: op.success.params,
      }).pipe(Effect.option);

      if (Option.isNone(written)) {
        return said(500, LOG_UNWRITTEN);
      }

      const done = yield* op.success.run;

      yield* record(log, asked, {
        event: "answered",
        status: done.status,
        said: done.said,
      }).pipe(Effect.ignore);

      if (done.after !== undefined) {
        yield* Effect.forkDetach(
          Effect.flatMap(done.after, (after) =>
            record(log, asked, { event: "after", said: after }).pipe(
              Effect.ignore
            )
          )
        );
      }

      return { status: done.status, body: done.body } satisfies Said;
    });

  const answerTo: (
    down: Down
  ) => Effect.Effect<Up, never, Host | FileSystem.FileSystem> = (down) =>
    down.ask === "challenge"
      ? Effect.map(Clock.currentTimeMillis, (now) => {
          const nonce = newNonce();
          challenges = handOut(challenges, nonce, now);

          return { id: down.id, nonce } satisfies Up;
        })
      : Effect.map(
          take(down),
          ({ status, body }) =>
            ({ status, id: down.id, body: JSON.stringify(body) }) satisfies Up
        );

  return answerTo;
};
