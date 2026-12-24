import {
  handOut,
  newChallenges,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import {
  Down,
  MAX_ATTACHMENT_BYTES,
  storedBytes,
} from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import type { Attachment } from "../../src/hub/sample.ts";
import { Hub } from "../../src/hub/worker.ts";
import type { HubEnv, HubSocket, HubState } from "../../src/hub/worker.ts";
import { githubSettings, walkSignIn } from "./github.ts";
import type { Send } from "./github.ts";

/** Where the page of the hub in the fake Worker is opened. */
export const ORIGIN = "https://hub.example.com";

const NO_REGISTRY = "http://127.0.0.1:1/t3";

/** Why the hub closed a socket. */
export interface Closing {
  readonly code: number;
  readonly reason: string;
}

class HubEnd implements HubSocket {
  readyState: number = WebSocket.OPEN;
  closing: Closing | null = null;
  readonly heard: string[] = [];
  #attachment: Attachment | null = null;

  send(frame: string) {
    if (this.readyState !== WebSocket.OPEN) {
      throw new TypeError("Can't call WebSocket send() after close().");
    }

    this.heard.push(frame);
  }

  close(code = 1005, reason = "") {
    if (this.readyState === WebSocket.OPEN) {
      this.readyState = WebSocket.CLOSING;
      this.closing = { code, reason };
    }
  }

  serializeAttachment(attachment: Attachment) {
    if (storedBytes(JSON.stringify(attachment)) > MAX_ATTACHMENT_BYTES) {
      throw new Error("A WebSocket 'attachment' cannot be larger than that.");
    }

    this.#attachment = structuredClone(attachment);
  }

  deserializeAttachment() {
    return structuredClone(this.#attachment);
  }
}

class Pair {
  readonly 0 = null;
  readonly 1 = new HubEnd();
}

Reflect.set(globalThis, "WebSocketPair", Pair);

/** A machine's end of a socket the hub took. */
export interface MachineEnd {
  /** Every frame the hub sent, oldest first. */
  readonly heard: readonly string[];
  /** Sends the hub a frame, which nothing hears once the socket is gone. */
  readonly say: (frame: string | ArrayBuffer) => void;
  /** How the hub closed the socket, or null while it has not. */
  readonly closing: () => Closing | null;
  /** Ends the socket, or answers the hub's close. */
  readonly close: () => void;
}

interface Held {
  readonly end: HubEnd;
  readonly tag: string | undefined;
}

/**
 * The hub in a Durable Object of its own, with GitHub sign-in through the fake GitHub. As on Workers,
 * a socket the hub closed stays listed until the machine answers the close, and until then `send` on
 * it throws while what the machine sends still arrives. `wake` starts the hub again on what it
 * stored with its sockets open, and `restart` does with none. `uncaught` is what a frame made it throw.
 */
export const durableObject = (
  secrets: HubEnv = {},
  now: () => number = Date.now
) => {
  const env = {
    ...githubSettings(ORIGIN),
    HUB_T3_REGISTRY: NO_REGISTRY,
    ...secrets,
  };

  const stored = new Map<string, string>();
  const uncaught: string[] = [];
  const background: Promise<unknown>[] = [];
  let alarmAt: number | null = null;
  let held: readonly Held[] = [];

  const state: HubState = {
    storage: {
      kv: {
        get: (key) => stored.get(key),
        put: (key, value) => {
          stored.set(key, value);
        },
        delete: (key) => {
          stored.delete(key);
        },
        list: ({ prefix }) =>
          [...stored].filter(([key]) => key.startsWith(prefix)),
      },
      getAlarm: async () => await Promise.resolve(alarmAt),
      setAlarm: async (at) => {
        alarmAt = at;
        await Promise.resolve();
      },
    },
    acceptWebSocket: (end, [tag]) => {
      if (end instanceof HubEnd) {
        held = [...held, { end, tag }];
      }
    },
    getWebSockets: (tag) =>
      held.flatMap((each) =>
        tag === undefined || each.tag === tag ? [each.end] : []
      ),
    blockConcurrencyWhile: async (first) => await first(),
    waitUntil: (started) => {
      background.push(started);
    },
  };

  let hub = new Hub(state, env, now);

  const send = async (
    method: string,
    pathname: string,
    headers: Readonly<Record<string, string>>,
    body: string
  ) =>
    await hub.fetch(
      new Request(`${ORIGIN}${pathname}`, {
        method,
        headers: { host: new URL(ORIGIN).host, ...headers },
        body: method === "GET" ? undefined : body,
      })
    );

  const endOf = (end: HubEnd) => {
    const isHeld = () => held.some((each) => each.end === end);

    return {
      heard: end.heard,
      say: (frame) => {
        if (!isHeld()) {
          return;
        }

        try {
          hub.webSocketMessage(end, frame);
        } catch (error) {
          uncaught.push(String(error));
        }
      },
      closing: () => end.closing,
      close: () => {
        if (isHeld()) {
          held = held.filter((each) => each.end !== end);
          hub.webSocketClose(end);
        }
      },
    } satisfies MachineEnd;
  };

  return {
    send,
    uncaught,
    fetch: async (request: Request) => await hub.fetch(request),
    dial: async (token: string) => {
      const before = held.length;

      const { status } = await send(
        "GET",
        "/api/spoke",
        { upgrade: "websocket", authorization: `Bearer ${token}` },
        ""
      );

      const taken = held.length > before ? held.at(-1) : undefined;

      return { status, end: taken === undefined ? null : endOf(taken.end) };
    },
    alarmAt: () => alarmAt,
    ring: async () => {
      alarmAt = null;
      await hub.alarm();
      await Promise.all(background.splice(0));
    },
    wake: () => {
      hub = new Hub(state, env, now);
    },
    restart: () => {
      for (const { end } of held) {
        hub.webSocketClose(end);
      }

      held = [];
      hub = new Hub(state, env, now);
    },
    stored: () => JSON.stringify([...stored]),
  };
};

/** The run a spoke in these tests says it started. */
export const RUN = "20261130T120030000Z-a1b2c3";

/**
 * The spoke at a machine's end of a socket, which trusts the hub keys `trusts` gives. `answer`
 * answers what the hub sent since the last time, and gives the signed requests it took.
 */
export const spokeAt = (
  end: MachineEnd,
  trusts: () => readonly string[],
  now: () => number = Date.now
) => {
  const challenges = newChallenges();
  let read = 0;

  const answerTo = (down: Down) => {
    if (down.ask === "challenge") {
      return { id: down.id, nonce: handOut(challenges, now()) } satisfies Up;
    }

    const verdict = verifyRequest(
      down,
      trusts(),
      { wall: now(), steady: now() },
      challenges
    );

    return (
      verdict.ok
        ? {
            id: down.id,
            status: 202,
            body: JSON.stringify({ asked: true, run: RUN }),
          }
        : {
            id: down.id,
            status: 403,
            body: JSON.stringify({ error: verdict.why }),
          }
    ) satisfies Up;
  };

  return {
    unread: () => end.heard.length > read,
    answer: () => {
      const frames = end.heard.slice(read);
      read = end.heard.length;

      return frames
        .flatMap((frame) =>
          Option.toArray(Schema.decodeUnknownOption(Down)(frame))
        )
        .flatMap((down) => {
          const up = answerTo(down);
          end.say(JSON.stringify(up));

          return down.ask === "do" && "status" in up && up.status === 202
            ? [down.body]
            : [];
        });
    },
  };
};

/** Signs in to the page of a hub in a Durable Object, and gives the session cookies. */
export const pageCookie = async (send: Send) => {
  const { cookie } = await walkSignIn(send, ORIGIN);

  return cookie;
};
