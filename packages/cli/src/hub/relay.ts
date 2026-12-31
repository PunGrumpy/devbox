import { createPrivateKey, randomUUID } from "node:crypto";
import type { KeyObject } from "node:crypto";

import type { Answer } from "@devbox/machine/http.ts";
import {
  fingerprint,
  KEY_HEADER,
  Nonce,
  publicKeyOf,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import type { Down, Up } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import { lost, SPOKE_ACTIONS, spokeReply } from "./act.ts";
import type { SpokeAction } from "./act.ts";
import { refuse } from "./login.ts";
import type { Reply } from "./login.ts";

/** The hub's signing key, from the `HUB_KEY` secret. */
export interface Signer {
  readonly privateKey: KeyObject;
  /** Public, base64url: what `--trust=` takes. */
  readonly key: string;
  /** What a spoke reports in `trusts` when it trusts `key`. */
  readonly fingerprint: string;
}

/** The hub's key from an Ed25519 private key in PKCS8 PEM, the format of `devbox hub`'s `hub-key`. */
export const signerOf = (pem: string | undefined) => {
  if (pem === undefined || pem.trim() === "") {
    return Option.none<Signer>();
  }

  return Option.flatMap(
    Option.liftThrowable(createPrivateKey)(pem),
    (privateKey) => {
      if (privateKey.asymmetricKeyType !== "ed25519") {
        return Option.none<Signer>();
      }

      const key = publicKeyOf(privateKey);

      return Option.some({
        privateKey,
        key,
        fingerprint: fingerprint(key),
      } satisfies Signer);
    }
  );
};

export const NO_KEY = refuse(
  503,
  "Set the HUB_KEY secret on the Worker to an Ed25519 private key in PEM, such as the hub-key file of devbox hub."
);

/** One machine's socket, as far as the hub sends on it. */
export interface Line {
  readonly send: (text: string) => void;
}

/** What came of one frame sent down a line. */
export type Asked =
  | { readonly kind: "answered"; readonly up: Up }
  | { readonly kind: "gone" }
  | { readonly kind: "timeout" };

/** Calls `run` after `ms` milliseconds, unless what it gives is called first. */
export type Later = (run: () => void, ms: number) => () => void;

const later: Later = (run, ms) => {
  const timer = setTimeout(run, ms);

  return () => {
    clearTimeout(timer);
  };
};

interface Waiting {
  readonly line: Line;
  readonly settle: (asked: Asked) => void;
}

/**
 * The frames sent down and not yet answered, by id. They live only in memory: when the hub
 * forgets them, the page's request ends and the page may ask again.
 */
export class Calls {
  readonly #waiting = new Map<string, Waiting>();
  readonly #later: Later;

  constructor(after: Later = later) {
    this.#later = after;
  }

  /** Sends the frame `make` builds with a fresh id, and resolves with its answer. */
  async ask(line: Line, make: (id: string) => Down, timeoutMs: number) {
    const id = randomUUID();
    const { promise, resolve } = Promise.withResolvers<Asked>();

    const cancel = this.#later(() => {
      this.#settle(id, { kind: "timeout" });
    }, timeoutMs);

    this.#waiting.set(id, {
      line,
      settle: (asked) => {
        cancel();
        resolve(asked);
      },
    });

    try {
      line.send(JSON.stringify(make(id)));
    } catch {
      this.#settle(id, { kind: "gone" });
    }

    return await promise;
  }

  /** An answer that came up `line`. One for a frame sent down another line is ignored. */
  answer(line: Line, up: Up) {
    if (this.#waiting.get(up.id)?.line === line) {
      this.#settle(up.id, { kind: "answered", up });
    }
  }

  /** `line` closed, so nothing sent down it will be answered. */
  drop(line: Line) {
    for (const [id, waiting] of this.#waiting) {
      if (waiting.line === line) {
        this.#settle(id, { kind: "gone" });
      }
    }
  }

  #settle(id: string, asked: Asked) {
    const waiting = this.#waiting.get(id);
    this.#waiting.delete(id);
    waiting?.settle(asked);
  }
}

const CHALLENGE_MS = 5000;

const unanswered = (
  asked: Exclude<Asked, { kind: "answered" }>,
  name: string,
  said: (why: string) => string
) =>
  asked.kind === "timeout"
    ? refuse(504, said(`${name} did not answer in time`))
    : refuse(502, said(`${name} went away before it answered`));

const nonceOf = (up: Up) =>
  "nonce" in up ? Schema.decodeUnknownOption(Nonce)(up.nonce) : Option.none();

/** What the page asked a machine to do, once the hub admitted it. */
export interface Relayed {
  readonly name: string;
  readonly action: SpokeAction;
  readonly fields: Fields;
  readonly signer: Signer;
}

/** A signed request for a machine's spoke, and how long to wait for its answer. */
export interface Signing {
  readonly name: string;
  readonly action: Do;
  readonly fields: Fields;
  readonly signer: Signer;
  readonly timeoutMs: number;
  /** Asked right before the request is signed. Nothing is signed or sent once it says no. */
  readonly isStill?: () => boolean;
}

/**
 * What came of a signed request: the spoke's answer, none when what came up was no answer to it,
 * or the page's reply when the spoke never answered it.
 */
export type Told =
  | { readonly kind: "answered"; readonly answer: Option.Option<Answer> }
  | {
      readonly kind: "unanswered";
      /** Whether the signed request went out, so the spoke may have done what it asks. */
      readonly sent: boolean;
      readonly reply: Reply;
    };

/**
 * Asks the spoke on the machine's socket to do the action, the same two steps as
 * `GET /api/challenge` and `POST /api/do`: a nonce, then a request signed with it. The spoke
 * takes a signed request once. Asking again signs a new one, which it does again.
 */
export const tell = async (
  calls: Calls,
  linesOf: (name: string) => readonly Line[],
  { name, action, fields, isStill, signer, timeoutMs }: Signing,
  now: () => number
) => {
  const [line] = linesOf(name);

  if (line === undefined) {
    return {
      kind: "unanswered",
      sent: false,
      reply: refuse(
        409,
        `${name} is not connected to this hub now, so nothing was done. Try again once it shows as online.`
      ),
    } satisfies Told;
  }

  const challenged = await calls.ask(
    line,
    (id) => ({ id, ask: "challenge" }),
    CHALLENGE_MS
  );

  if (challenged.kind !== "answered") {
    return {
      kind: "unanswered",
      sent: false,
      reply: unanswered(challenged, name, (why) => `${why}. Try again.`),
    } satisfies Told;
  }

  const nonce = nonceOf(challenged.up);

  if (Option.isNone(nonce)) {
    return {
      kind: "unanswered",
      sent: false,
      reply: refuse(
        502,
        `${name} did not answer as this hub expects, so nothing was done. Update devbox there, then try again.`
      ),
    } satisfies Told;
  }

  if (isStill?.() === false) {
    return {
      kind: "unanswered",
      sent: false,
      reply: refuse(409, `Somebody took that back, so ${name} got nothing.`),
    } satisfies Told;
  }

  const signed = signRequest(
    signer.privateKey,
    new Date(now()),
    nonce.value,
    action,
    fields
  );

  const done = await calls.ask(
    line,
    (id) => ({
      id,
      ask: "do",
      body: signed.body,
      key: signed.headers[KEY_HEADER],
      signature: signed.headers[SIGNATURE_HEADER],
    }),
    timeoutMs
  );

  if (done.kind !== "answered") {
    return {
      kind: "unanswered",
      sent: true,
      reply: unanswered(done, name, (why) => lost(action, why, fields)),
    } satisfies Told;
  }

  const { up } = done;

  return {
    kind: "answered",
    answer:
      "status" in up
        ? Option.some({ status: up.status, body: up.body })
        : Option.none(),
  } satisfies Told;
};

/** Update, pair or apply, asked over the machine's socket, and the page's reply. */
export const relay = async (
  calls: Calls,
  linesOf: (name: string) => readonly Line[],
  { name, action, fields, signer }: Relayed,
  now: () => number
) => {
  const told = await tell(
    calls,
    linesOf,
    {
      name,
      action,
      signer,
      fields,
      timeoutMs: SPOKE_ACTIONS[action].timeoutMs,
    },
    now
  );

  return told.kind === "answered"
    ? spokeReply(action, name, told.answer)
    : told.reply;
};
