import type {
  DurableObjectNamespace,
  DurableObjectState,
  Request as WorkerRequest,
  WebSocket as WorkerSocket,
  WebSocketPair as WorkerSocketPair,
} from "@cloudflare/workers-types";
import { Http } from "@devbox/machine/http.ts";
import { Effect, Option, Result, Schema, Semaphore } from "effect";

import { answerRequest, heard, MAX_BODY_BYTES, TOO_LONG_FRAME } from "./api.ts";
import type { Edge } from "./api.ts";
import { CLOUDFLARE_PATH, MAX_CLOUDFLARE_BYTES } from "./cloudflare-ask.ts";
import { stillJoined } from "./enroll.ts";
import type { Kv } from "./enroll.ts";
import { gateOf, githubSignInOf } from "./github.ts";
import type { Gate } from "./github.ts";
import { askLatestT3 } from "./latest.ts";
import type { Received, Reply } from "./login.ts";
import { isMcp, MAX_MCP_BYTES, opensMcp, readTokenOf } from "./mcp.ts";
import type { ReadToken } from "./mcp.ts";
import { hookOf, notify } from "./notify.ts";
import { Calls, signerOf } from "./relay.ts";
import {
  Attachment,
  keepHalf,
  keepHost,
  nextSampleAt,
  passOverHalf,
  tick,
} from "./sample.ts";
import { sealerOf } from "./sealed.ts";
import type { Notice } from "./watch.ts";

/** What the hub uses of a socket a machine holds. */
export type HubSocket = Pick<
  WorkerSocket,
  | "close"
  | "deserializeAttachment"
  | "readyState"
  | "send"
  | "serializeAttachment"
>;

type Stored = string | number | boolean | object;

/** What the hub uses of its Durable Object. */
export interface HubState extends Pick<
  DurableObjectState,
  "blockConcurrencyWhile" | "waitUntil"
> {
  readonly storage: {
    readonly kv: {
      readonly get: (key: string) => Stored | undefined;
      readonly put: (key: string, value: string) => void;
      readonly delete: (key: string) => void;
      readonly list: (options: {
        readonly prefix: string;
      }) => Iterable<[string, Stored]>;
    };
    readonly getAlarm: () => Promise<number | null>;
    readonly setAlarm: (at: number) => Promise<void>;
  };
  readonly acceptWebSocket: (socket: HubSocket, tags: string[]) => void;
  readonly getWebSockets: (tag?: string) => readonly HubSocket[];
}

/** What the hub reads of a request. */
export type HubAsked = Pick<WorkerRequest, "method" | "url"> & {
  readonly body: AsyncIterable<Uint8Array> | null;
  readonly headers: Pick<WorkerRequest["headers"], "get">;
};

export interface HubEnv {
  readonly HUB_KEY?: string;
  readonly HUB_STORE_KEY?: string;
  readonly HUB_READ_TOKEN?: string;
  readonly DEVBOX_HUB_NOTIFY?: string;
  readonly DEVBOX_HUB_NOTIFY_SECRET?: string;
  readonly DEVBOX_HUB_NOTIFY_REX?: string;
  readonly HUB_GITHUB_USERS?: string;
  readonly GITHUB_CLIENT_ID?: string;
  readonly GITHUB_CLIENT_SECRET?: string;
  readonly HUB_URL?: string;
  readonly HUB_GITHUB_URL?: string;
  readonly HUB_GITHUB_API_URL?: string;
  /** Where the hub reads the newest T3 Code, npm's registry when unset. The smoke sets a fake. */
  readonly HUB_T3_REGISTRY?: string;
}

const gateFor = (env: HubEnv) => {
  const signIn = githubSignInOf(env);

  if (Result.isFailure(signIn)) {
    console.warn(signIn.failure);
  }

  return gateOf(Result.getSuccess(signIn));
};

const readTokenFor = (env: HubEnv) => {
  const token = readTokenOf(env.HUB_READ_TOKEN);

  if (Result.isFailure(token)) {
    console.warn(token.failure);
  }

  return Option.flatten(Result.getSuccess(token));
};

declare global {
  var WebSocketPair: typeof WorkerSocketPair;

  interface ResponseInit {
    webSocket?: WorkerSocket | null;
  }
}

const tagOf = (name: string) => name.toLowerCase();

const limitOf = (request: HubAsked) => {
  if (isMcp(request)) {
    return MAX_MCP_BYTES;
  }

  return new URL(request.url).pathname === CLOUDFLARE_PATH
    ? MAX_CLOUDFLARE_BYTES
    : MAX_BODY_BYTES;
};

const bodyOf = async (request: HubAsked) => {
  if (request.method === "GET" || request.body === null) {
    return "";
  }

  const limit = limitOf(request);

  if (Number(request.headers.get("content-length") ?? "0") > limit) {
    return null;
  }

  const chunks: Uint8Array[] = [];
  let bytes = 0;

  for await (const chunk of request.body) {
    bytes += chunk.length;

    if (bytes > limit) {
      return null;
    }

    chunks.push(chunk);
  }

  return new TextDecoder().decode(Buffer.concat(chunks));
};

const read = async (request: HubAsked, readToken: Option.Option<ReadToken>) => {
  const header = (name: string) => request.headers.get(name) ?? undefined;

  const unread =
    isMcp(request) &&
    !opensMcp(
      { headers: { authorization: header("authorization") } },
      readToken
    );

  return {
    method: request.method,
    url: request.url,
    headers: {
      authorization: header("authorization"),
      cookie: header("cookie"),
      origin: header("origin"),
      host: header("host"),
      upgrade: header("upgrade"),
      "content-type": header("content-type"),
      "mcp-protocol-version": header("mcp-protocol-version"),
    },
    body: unread ? "" : await bodyOf(request),
  } satisfies Received;
};

const responseOf = (reply: Reply) =>
  new Response(reply.body === "" ? null : reply.body, {
    status: reply.status,
    headers: reply.headers,
  });

const textOf = Schema.decodeUnknownOption(Schema.String);

const kvOf = (state: HubState) => {
  const { kv } = state.storage;

  const text: Kv = {
    get: (key) => Option.getOrUndefined(textOf(kv.get(key))),
    put: (key, value) => {
      kv.put(key, value);
    },
    delete: (key) => {
      kv.delete(key);
    },
    list: (prefix) =>
      [...kv.list({ prefix })].flatMap(([key, value]) =>
        Option.toArray(Option.map(textOf(value), (t) => [key, t] as const))
      ),
  };

  return text;
};

// WARNING: Workers list a socket the hub closed, and deliver what it sends, until its machine answers.
const isOpen = (socket: HubSocket) => socket.readyState === WebSocket.OPEN;

const attachmentOf = (socket: HubSocket) =>
  Schema.decodeUnknownOption(Attachment)(socket.deserializeAttachment());

const keepOn = (socket: HubSocket, attachment: Attachment) => {
  try {
    socket.serializeAttachment(attachment);

    return true;
  } catch {
    return false;
  }
};

const sent = async (env: HubEnv, notices: readonly Notice[]) => {
  const hooked = hookOf(
    env.DEVBOX_HUB_NOTIFY,
    env.DEVBOX_HUB_NOTIFY_SECRET,
    env.DEVBOX_HUB_NOTIFY_REX
  );

  if (Result.isFailure(hooked)) {
    console.warn(hooked.failure);

    return;
  }

  if (Option.isNone(hooked.success)) {
    return;
  }

  const all = await Effect.runPromise(
    notify(hooked.success.value, notices).pipe(Effect.provide(Http.layer))
  );

  if (!all) {
    console.warn("a notification could not be sent");
  }
};

/**
 * The one hub: the machines' sockets, their enrollment, the samples taken each minute, its
 * Cloudflare login and what it publishes.
 */
export class Hub {
  readonly #state: HubState;
  readonly #env: HubEnv;
  readonly #kv: Kv;
  readonly #calls = new Calls();
  readonly #edge: Edge;
  readonly #gate: Gate;
  readonly #now: () => number;

  constructor(state: HubState, env: HubEnv, now: () => number = Date.now) {
    this.#state = state;
    this.#now = now;
    this.#env = env;
    this.#gate = gateFor(env);
    this.#kv = kvOf(state);
    this.#edge = {
      signer: Option.getOrNull(signerOf(env.HUB_KEY)),
      sealer: sealerOf(env.HUB_STORE_KEY),
      readToken: readTokenFor(env),
      kv: this.#kv,
      attachments: () => this.#attachments(),
      calls: this.#calls,
      linesOf: (name) => this.#open(tagOf(name)),
      close: (name) => {
        for (const socket of this.#open(tagOf(name))) {
          this.#calls.drop(socket);
          socket.close(1000, "This machine left the hub.");
        }
      },
      tunnels: Semaphore.makeUnsafe(1),
      now,
    };
    void state.blockConcurrencyWhile(async () => {
      if ((await state.storage.getAlarm()) === null) {
        await state.storage.setAlarm(nextSampleAt(now()));
      }
    });
  }

  #open(tag?: string) {
    return this.#state.getWebSockets(tag).filter(isOpen);
  }

  #attachments() {
    return stillJoined(
      this.#kv,
      this.#open().flatMap((socket) => Option.toArray(attachmentOf(socket)))
    );
  }

  async fetch(request: HubAsked) {
    const gated = await this.#gate(await read(request, this.#edge.readToken));

    if (gated instanceof Response) {
      return gated;
    }

    const answered = await Effect.runPromise(
      answerRequest(gated, this.#edge).pipe(Effect.provide(Http.layer))
    );

    return "accept" in answered
      ? this.#accept(answered.accept)
      : responseOf(answered);
  }

  #accept(name: string) {
    for (const older of this.#open(tagOf(name))) {
      this.#calls.drop(older);
      older.close(4000, "A newer connection took this machine's place.");
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.#state.acceptWebSocket(server, [tagOf(name)]);
    server.serializeAttachment({ name, latest: null } satisfies Attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: HubSocket, frame: string | ArrayBuffer) {
    if (!isOpen(socket)) {
      return;
    }

    const attachment = attachmentOf(socket);

    if (Option.isNone(attachment)) {
      socket.close(1011, "The hub lost track of this socket.");

      return;
    }

    if (frame instanceof ArrayBuffer) {
      socket.close(1003, "Send text frames.");

      return;
    }

    const meant = heard(attachment.value, frame, this.#now());

    if (meant.kind === "report") {
      if (keepOn(socket, meant.attachment)) {
        socket.send(meant.reply);
      } else {
        this.#refuse(socket, TOO_LONG_FRAME);
      }
    } else if (meant.kind === "host") {
      keepHost(this.#kv, attachment.value.name, meant.host, meant.receivedAt);
    } else if (meant.kind === "half") {
      keepHalf(this.#kv, attachment.value.name, meant.half, meant.receivedAt);
    } else if (meant.kind === "half-passed-over") {
      passOverHalf(this.#kv, attachment.value.name, meant.why);
    } else if (meant.kind === "answer") {
      this.#calls.answer(socket, meant.answer);
    } else if (meant.kind === "refused") {
      this.#refuse(socket, meant);
    }
  }

  #refuse(socket: HubSocket, { code, reason }: typeof TOO_LONG_FRAME) {
    this.#calls.drop(socket);
    socket.close(code, reason);
  }

  webSocketClose(socket: HubSocket) {
    this.#calls.drop(socket);
  }

  webSocketError(socket: HubSocket) {
    this.#calls.drop(socket);
  }

  async alarm() {
    const now = this.#now();
    const notices = tick(this.#kv, this.#attachments(), now);
    await this.#state.storage.setAlarm(nextSampleAt(now));

    if (notices.length > 0) {
      this.#state.waitUntil(sent(this.#env, notices));
    }

    await Effect.runPromise(
      askLatestT3(this.#kv, now, this.#env.HUB_T3_REGISTRY).pipe(
        Effect.provide(Http.layer)
      )
    );
  }
}

interface Env extends HubEnv {
  readonly HUB: DurableObjectNamespace;
}

export default {
  fetch: async (request: WorkerRequest, env: Env) =>
    await env.HUB.get(env.HUB.idFromName("hub")).fetch(request),
};
