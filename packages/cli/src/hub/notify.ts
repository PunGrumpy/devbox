import { createHash, createHmac } from "node:crypto";

import { Http, okBody } from "@devbox/machine/http.ts";
import { Clock, Effect, Option, Result, Schedule } from "effect";
import { Base64 } from "effect/encoding";

import { sentence, webhookBody } from "./watch.ts";
import type { Notice } from "./watch.ts";

/** Where notices go, the key that signs them when the hub has a secret, and whether programs are told about. */
export interface Hook {
  readonly url: URL;
  readonly key: Uint8Array | null;
  readonly programs: boolean;
}

const SECRET_PREFIX = /^whsec_/u;

/**
 * The hook that `DEVBOX_HUB_NOTIFY` and `DEVBOX_HUB_NOTIFY_SECRET` name: none when no URL is set,
 * or why nothing will be sent. The secret is base64, with or without Standard Webhooks' `whsec_`.
 * `DEVBOX_HUB_NOTIFY_REX=0` leaves out the programs in Rex terminals.
 */
export const hookOf = (
  named: string | undefined,
  secret: string | undefined,
  rex?: string
) => {
  if (named === undefined || named === "") {
    return Result.succeed(Option.none<Hook>());
  }

  const url = URL.parse(named);

  if (url === null || !["http:", "https:"].includes(url.protocol)) {
    return Result.fail(
      "DEVBOX_HUB_NOTIFY is not a URL that starts with https:// or http://, so nothing will be sent"
    );
  }

  const programs = rex !== "0";

  if (secret === undefined || secret === "") {
    return Result.succeed(Option.some<Hook>({ url, programs, key: null }));
  }

  const key = Base64.decode(secret.replace(SECRET_PREFIX, ""));

  return Result.isSuccess(key) && key.success.length > 0
    ? Result.succeed(Option.some<Hook>({ url, programs, key: key.success }))
    : Result.fail(
        "DEVBOX_HUB_NOTIFY_SECRET is not base64, so nothing will be sent"
      );
};

const idOf = (notice: Notice) =>
  `msg_${createHash("sha256").update(JSON.stringify(notice)).digest("hex").slice(0, 32)}`;

const signed = (key: Uint8Array, id: string, body: string) =>
  Effect.map(Clock.currentTimeMillis, (ms) => {
    const timestamp = String(Math.floor(ms / 1000));

    const mac = createHmac("sha256", key)
      .update(`${id}.${timestamp}.${body}`)
      .digest("base64");

    return {
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${mac}`,
    };
  });

const KINDS_NAMED: ReadonlySet<Notice["kind"]> = new Set([
  "program",
  "usage",
  "unit",
  "backup",
  "project",
  "unsaved",
]);

const TRIES_AFTER_THE_FIRST = 2;

const BACKOFF = Schedule.exponential("1 second");

const SEND_MS = 10_000;

interface Message {
  readonly text: string;
  /** Null to leave it unsigned. */
  readonly signing: { readonly key: Uint8Array; readonly id: string } | null;
  readonly headers: Readonly<Record<string, string>>;
}

/** Sends a message once, or fails with the status that refused it, which is null when nothing answered. */
export const post = (url: URL, { headers, signing, text }: Message) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const message = webhookBody(url, text);

    const signature =
      signing === null
        ? {}
        : yield* signed(signing.key, signing.id, message.body);

    const all = { ...signature, ...headers };

    const answered = yield* http.post(
      url.href,
      Object.keys(all).length === 0 ? message : { ...message, headers: all },
      SEND_MS
    );

    if (Option.isNone(okBody(answered))) {
      return yield* Effect.fail(
        Option.getOrNull(Option.map(answered, ({ status }) => status))
      );
    }
  });

/** Sends a notice, up to three times, and fails as `post` does. */
export const sendOne = (
  { key, url }: Pick<Hook, "key" | "url">,
  notice: Notice
) =>
  post(url, {
    headers: KINDS_NAMED.has(notice.kind) ? { "devbox-kind": notice.kind } : {},
    signing: key === null ? null : { key, id: idOf(notice) },
    text: sentence(notice),
  }).pipe(Effect.retry({ schedule: BACKOFF, times: TRIES_AFTER_THE_FIRST }));

/**
 * Sends each notice, trying one that fails twice more. Says whether every notice went. Notices
 * about programs are dropped when the hook leaves them out.
 */
export const notify = (hook: Hook, notices: readonly Notice[]) =>
  Effect.map(
    Effect.forEach(
      notices.filter((n) => hook.programs || n.kind !== "program"),
      (notice) => Effect.isSuccess(sendOne(hook, notice)),
      { concurrency: "unbounded" }
    ),
    (sent) => sent.every(Boolean)
  );
