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
import { MAX_STORED_BYTES, storedSize } from "./kv.ts";
import { databaseOver, memorySql } from "./record.ts";

/** Where the page of the hub in the fake Worker is opened. */
export const ORIGIN = "https://hub.example.com";

const NO_REGISTRY = "http://127.0.0.1:1/t3";
const NO_RELEASES = "http://127.0.0.1:1/t3os";

/** Makes the next writes fail, as a Durable Object does when its storage will not take them. */
export interface Breaking {
  /** Makes `count` puts throw, the first of them after `after` more have gone through. */
  readonly puts: (count: number, after?: number) => void;
  /** Makes the next `count` calls to `setAlarm` throw. */
  readonly alarms: (count: number) => void;
}

const TRANSACTION = /^\s*(?:BEGIN|COMMIT|END|RELEASE|ROLLBACK|SAVEPOINT)\b/iu;

/** Why the hub closed a socket. */
interface Closing {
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
 * A key and its value hold `MAX_STORED_BYTES` together, as they do in a SQLite-backed Durable
 * Object, counting two bytes for each character of a value that holds one past Latin-1. `rows`
 * counts the rows written: one for each put, delete and alarm set. `rowsRead` counts the rows read
 * from what is kept by key: one for each get, and one for each a list finds. `breaking` makes writes fail.
 * `sql` reads and changes what it keeps in SQLite, as nobody but a test can.
 * `writes` counts the writes a crash can come between: those with no await between them are one.
 */
export const durableObject = (
  secrets: HubEnv = {},
  now: () => number = Date.now
) => {
  const env = {
    ...githubSettings(ORIGIN),
    HUB_T3_REGISTRY: NO_REGISTRY,
    HUB_T3OS_RELEASES: NO_RELEASES,
    ...secrets,
  };

  const stored = new Map<string, string>();
  const database = databaseOver(memorySql());
  const { sql } = database;
  const uncaught: string[] = [];
  const background: Promise<unknown>[] = [];
  let groups = 0;
  let writing = false;
  let alarmAt: number | null = null;
  let held: readonly Held[] = [];
  let rows = 0;
  let rowsRead = 0;
  let skipPuts = 0;
  let brokenPuts = 0;
  let brokenAlarms = 0;

  const putting = () => {
    if (brokenPuts === 0) {
      return;
    }

    if (skipPuts > 0) {
      skipPuts -= 1;

      return;
    }

    brokenPuts -= 1;

    throw new Error("The storage of this Durable Object took no write.");
  };

  const write = (change: () => void) => {
    if (!writing) {
      writing = true;
      groups += 1;
      queueMicrotask(() => {
        writing = false;
      });
    }

    change();
  };

  const state: HubState = {
    storage: {
      kv: {
        get: (key) => {
          rowsRead += 1;

          return stored.get(key);
        },
        put: (key, value) => {
          putting();

          if (storedSize(key, value) > MAX_STORED_BYTES) {
            throw new Error("A key and its value cannot be larger than that.");
          }

          rows += 1;
          write(() => {
            stored.set(key, value);
          });
        },
        delete: (key) => {
          putting();
          rows += 1;
          write(() => {
            stored.delete(key);
          });
        },
        list: ({ prefix }) => {
          const found = [...stored].filter(([key]) => key.startsWith(prefix));
          rowsRead += found.length;

          return found;
        },
      },
      sql: {
        exec: (statement, ...values) => {
          if (TRANSACTION.test(statement)) {
            throw new Error(
              "A Durable Object takes transactionSync() for this."
            );
          }

          const found = [...sql(statement, ...values)];

          return { toArray: () => found };
        },
      },
      transactionSync: (run) => {
        const before = new Map(stored);

        try {
          return database.atomically(run);
        } catch (error) {
          stored.clear();

          for (const [key, value] of before) {
            stored.set(key, value);
          }

          throw error;
        }
      },
      getAlarm: async () => await Promise.resolve(alarmAt),
      setAlarm: async (at) => {
        await Promise.resolve();

        if (brokenAlarms > 0) {
          brokenAlarms -= 1;

          throw new Error("The storage of this Durable Object took no write.");
        }

        rows += 1;
        alarmAt = at;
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
    sql,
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
    writes: () => groups,
    ring: async () => {
      alarmAt = null;
      await hub.alarm();
      await Promise.all(background.splice(0));
    },
    settle: async () => {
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
    stored: () =>
      JSON.stringify([
        ...stored,
        ...sql("SELECT name FROM sqlite_master WHERE name = 'record'").flatMap(
          () => sql("SELECT * FROM record")
        ),
      ]),
    value: (key: string) => stored.get(key),
    keys: () => [...stored.keys()].toSorted(),
    rows: () => rows,
    rowsRead: () => rowsRead,
    breaking: {
      puts: (count, after = 0) => {
        brokenPuts = count;
        skipPuts = after;
      },
      alarms: (count) => {
        brokenAlarms = count;
      },
    } satisfies Breaking,
  };
};

/** Runs `each` for every minute from `from` to `last`, each after the one before it. */
export const eachMinute = async (
  last: number,
  each: (minute: number) => Promise<void>,
  from = 0
) => {
  if (from > last) {
    return;
  }

  await each(from);
  await eachMinute(last, each, from + 1);
};

/** The run a spoke in these tests says it started. */
export const RUN = "20261130T120030000Z-a1b2c3";

/**
 * The spoke at a machine's end of a socket, which trusts the hub keys `trusts` gives. `answer`
 * answers what the hub sent since the last time, and gives its answer to each signed request.
 */
export const spokeAt = (
  end: MachineEnd,
  trusts: () => readonly string[],
  now: () => number = Date.now
) => {
  const challenges = newChallenges();
  let read = 0;

  const takes = (down: Extract<Down, { readonly ask: "do" }>) => {
    const verdict = verifyRequest(
      down,
      trusts(),
      { wall: now(), steady: now() },
      challenges
    );

    return verdict.ok
      ? { status: 202, body: JSON.stringify({ asked: true, run: RUN }) }
      : { status: 403, body: JSON.stringify({ error: verdict.why }) };
  };

  const says = (up: Up) => {
    end.say(JSON.stringify(up));
  };

  const asked = () =>
    end.heard
      .slice(read)
      .flatMap((frame) =>
        Option.toArray(Schema.decodeUnknownOption(Down)(frame))
      );

  return {
    unread: () => asked().length > 0,
    answer: () => {
      const downs = asked();
      read = end.heard.length;

      return downs.flatMap((down) => {
        if (down.ask === "challenge") {
          says({ id: down.id, nonce: handOut(challenges, now()) });

          return [];
        }

        const reply = takes(down);
        says({ id: down.id, ...reply });

        return [reply];
      });
    },
  };
};

/** Signs in to the page of a hub in a Durable Object, and gives the session cookies. */
export const pageCookie = async (send: Send) => {
  const { cookie } = await walkSignIn(send, ORIGIN);

  return cookie;
};
