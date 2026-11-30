import type {
  DurableObjectNamespace,
  DurableObjectState,
  Request as WorkerRequest,
  WebSocket as WorkerSocket,
  WebSocketPair as WorkerSocketPair,
} from "@cloudflare/workers-types";
import { Option, Schema } from "effect";

import { heard, MAX_BODY_BYTES, route } from "./api.ts";
import type { Kv } from "./enroll.ts";
import type { HubRequest, Reply } from "./login.ts";
import { Calls, relay, signerOf } from "./relay.ts";
import type { Signer } from "./relay.ts";
import { Attachment, nextSampleAt, tick } from "./sample.ts";
import { sentence, webhookBody } from "./watch.ts";
import type { Notice } from "./watch.ts";

interface Env {
  readonly HUB: DurableObjectNamespace;
  readonly HUB_TOKEN?: string;
  readonly HUB_KEY?: string;
  readonly DEVBOX_HUB_NOTIFY?: string;
}

declare global {
  var WebSocketPair: typeof WorkerSocketPair;

  interface ResponseInit {
    webSocket?: WorkerSocket | null;
  }
}

const tagOf = (name: string) => name.toLowerCase();

const bodyOf = async (request: WorkerRequest) => {
  if (request.method === "GET") {
    return "";
  }

  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) {
    return null;
  }

  const text = await request.text();

  return new TextEncoder().encode(text).length > MAX_BODY_BYTES ? null : text;
};

const read = async (request: WorkerRequest) => {
  const header = (name: string) => request.headers.get(name) ?? undefined;

  return {
    method: request.method,
    url: request.url,
    headers: {
      authorization: header("authorization"),
      cookie: header("cookie"),
      origin: header("origin"),
      host: header("host"),
      upgrade: header("upgrade"),
    },
    body: await bodyOf(request),
  } satisfies HubRequest;
};

const responseOf = (reply: Reply) =>
  new Response(reply.body === "" ? null : reply.body, {
    status: reply.status,
    headers: reply.headers,
  });

const textOf = Schema.decodeUnknownOption(Schema.String);

const kvOf = (state: DurableObjectState) => {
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

const attachmentOf = (socket: WorkerSocket) =>
  Schema.decodeUnknownOption(Attachment)(socket.deserializeAttachment());

const notify = async (
  named: string | undefined,
  notices: readonly Notice[]
) => {
  if (named === undefined || named === "" || notices.length === 0) {
    return;
  }

  if (!URL.canParse(named)) {
    console.warn("DEVBOX_HUB_NOTIFY is not a URL, so nothing was sent");

    return;
  }

  const url = new URL(named);

  const sent = await Promise.allSettled(
    notices.map(async (notice) => {
      const { body, contentType } = webhookBody(url, sentence(notice));

      return await fetch(url, {
        body,
        method: "POST",
        headers: { "content-type": contentType },
        signal: AbortSignal.timeout(10_000),
      });
    })
  );

  if (sent.some((s) => s.status === "rejected" || !s.value.ok)) {
    console.warn("a notification could not be sent");
  }
};

/** The one hub: the machines' sockets, their enrollment, and the samples taken each minute. */
export class Hub {
  readonly #state: DurableObjectState;
  readonly #env: Env;
  readonly #kv: Kv;
  readonly #signer: Signer | null;
  readonly #calls = new Calls();

  constructor(state: DurableObjectState, env: Env) {
    this.#state = state;
    this.#env = env;
    this.#kv = kvOf(state);
    this.#signer = Option.getOrNull(signerOf(env.HUB_KEY));
    void state.blockConcurrencyWhile(async () => {
      if ((await state.storage.getAlarm()) === null) {
        await state.storage.setAlarm(nextSampleAt(Date.now()));
      }
    });
  }

  #attachments() {
    return this.#state
      .getWebSockets()
      .flatMap((socket) => Option.toArray(attachmentOf(socket)));
  }

  async fetch(request: WorkerRequest) {
    const routed = route(await read(request), {
      token: this.#env.HUB_TOKEN ?? null,
      signer: this.#signer,
      kv: this.#kv,
      attachments: () => this.#attachments(),
      now: Date.now(),
    });

    if ("accept" in routed) {
      return this.#accept(routed.accept);
    }

    if ("relay" in routed) {
      return responseOf(
        await relay(
          this.#calls,
          (name) => this.#state.getWebSockets(tagOf(name)),
          routed.relay,
          Date.now
        )
      );
    }

    return responseOf(routed);
  }

  #accept(name: string) {
    for (const older of this.#state.getWebSockets(tagOf(name))) {
      this.#calls.drop(older);
      older.close(4000, "A newer connection took this machine's place.");
    }

    const { 0: client, 1: server } = new WebSocketPair();
    this.#state.acceptWebSocket(server, [tagOf(name)]);
    server.serializeAttachment({ name, latest: null } satisfies Attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WorkerSocket, frame: string | ArrayBuffer) {
    const attachment = attachmentOf(socket);

    if (Option.isNone(attachment)) {
      socket.close(1011, "The hub lost track of this socket.");

      return;
    }

    if (frame instanceof ArrayBuffer) {
      socket.close(1003, "Send text frames.");

      return;
    }

    const meant = heard(attachment.value, frame, Date.now());

    if (meant.kind === "report") {
      socket.serializeAttachment(meant.attachment);
    } else if (meant.kind === "answer") {
      this.#calls.answer(socket, meant.answer);
    } else if (meant.kind === "refused") {
      this.#calls.drop(socket);
      socket.close(meant.code, meant.reason);
    }
  }

  webSocketClose(socket: WorkerSocket) {
    this.#calls.drop(socket);
  }

  webSocketError(socket: WorkerSocket) {
    this.#calls.drop(socket);
  }

  async alarm() {
    const now = Date.now();
    const notices = tick(this.#kv, this.#attachments(), now);
    await this.#state.storage.setAlarm(nextSampleAt(now));
    await notify(this.#env.DEVBOX_HUB_NOTIFY, notices);
  }
}

export default {
  fetch: async (request: WorkerRequest, env: Env) =>
    await env.HUB.get(env.HUB.idFromName("hub")).fetch(request),
};
