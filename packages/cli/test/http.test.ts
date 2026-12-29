import { beforeAll, describe, expect, test } from "bun:test";
import net from "node:net";

import { Http, MOST_UNSENT_BYTES } from "@devbox/machine/http.ts";
import type { Ended, Listener } from "@devbox/machine/http.ts";
import { Effect, Option, Schema } from "effect";
import { constVoid } from "effect/Function";

const fetchText = async (url: string) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      const http = yield* Http;

      return yield* http.fetchText(url, 2000);
    }).pipe(Effect.provide(Http.layer))
  );

test("Http.request reads an answer past a megabyte only for who asks for it", async () => {
  const server = Bun.serve({
    fetch: () => new Response("x".repeat(2 * 1024 * 1024)),
    hostname: "127.0.0.1",
    port: 0,
  });

  const read = async (mostBytes?: number) => {
    const answer = await Effect.runPromise(
      Effect.flatMap(Http, (http) =>
        http.request(server.url.href, { method: "GET", mostBytes }, 5000)
      ).pipe(Effect.provide(Http.layer))
    );

    return Option.isSome(answer);
  };

  try {
    expect(await read()).toBe(false);
    expect(await read(3 * 1024 * 1024)).toBe(true);
    expect(await read(1024)).toBe(false);
  } finally {
    await server.stop(true);
  }
});

describe("Http.fetchText", () => {
  test("gives the body of a 200 and nothing for any other answer or none", async () => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (req) =>
        new URL(req.url).pathname === "/ok"
          ? new Response("hello")
          : new Response("gone", { status: 404 }),
    });

    const origin = `http://127.0.0.1:${server.port}`;

    try {
      const found = await fetchText(`${origin}/ok`);
      expect(Option.map(found, ({ body }) => body)).toEqual(
        Option.some("hello")
      );
      expect(Option.getOrThrow(found).ms).toBeGreaterThanOrEqual(0);
      expect(Option.isNone(await fetchText(`${origin}/missing`))).toBe(true);
    } finally {
      await server.stop(true);
    }

    expect(Option.isNone(await fetchText(`${origin}/ok`))).toBe(true);
  });
});

describe("Http.fetchText", () => {
  test("reads a small answer and gives up on one past a megabyte, with or without its length", async () => {
    const big = "x".repeat(2 * 1024 * 1024);

    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (req) => {
        const path = new URL(req.url).pathname;

        if (path === "/small") {
          return new Response("ok");
        }

        if (path === "/sized") {
          return new Response(big);
        }

        return new Response(
          new ReadableStream({
            start: (c) => {
              for (let i = 0; i < 32; i += 1) {
                c.enqueue(new TextEncoder().encode(big.slice(0, 65_536)));
              }

              c.close();
            },
          })
        );
      },
    });

    try {
      const at = async (path: string) =>
        await fetchText(`http://127.0.0.1:${server.port}${path}`);

      expect(Option.map(await at("/small"), ({ body }) => body)).toEqual(
        Option.some("ok")
      );
      expect(Option.isNone(await at("/sized"))).toBe(true);
      expect(Option.isNone(await at("/streamed"))).toBe(true);
    } finally {
      await server.stop(true);
    }
  });
});

describe("Http.dial", () => {
  test("a ping is answered by the other side's server, with nothing said to its code", async () => {
    const said: unknown[] = [];

    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (req, self) =>
        self.upgrade(req) ? undefined : new Response("not a socket"),
      websocket: {
        message: (_, text) => {
          said.push(text);
        },
      },
    });

    const opened = Promise.withResolvers<null>();
    const ponged = Promise.withResolvers<null>();

    const line = await Effect.runPromise(
      Effect.gen(function* () {
        const http = yield* Http;

        return yield* http.dial(
          `ws://127.0.0.1:${server.port}`,
          {},
          {
            opened: () => {
              opened.resolve(null);
            },
            frame: (text) => {
              said.push(text);
            },
            ponged: () => {
              ponged.resolve(null);
            },
            ended: () => {
              ponged.reject(new Error("the socket ended"));
            },
          }
        );
      }).pipe(Effect.provide(Http.layer))
    );

    try {
      await opened.promise;
      line.ping();
      await ponged.promise;
      expect(said).toEqual([]);
    } finally {
      line.close();
      await server.stop(true);
    }
  });
});

const dialed = async (
  url: string,
  listener: Partial<Listener>,
  headers: Record<string, string> = {}
) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      const http = yield* Http;

      return yield* http.dial(
        url,
        { headers },
        { opened: constVoid, frame: constVoid, ended: constVoid, ...listener }
      );
    }).pipe(Effect.provide(Http.layer))
  );

const ACCEPT = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const Listening = Schema.Struct({ port: Schema.Number });

const hungHub = async ({ reads }: { readonly reads: boolean }) => {
  const cut = Promise.withResolvers<null>();
  const listening = Promise.withResolvers<number>();

  const server = net.createServer((socket) => {
    socket.on("error", constVoid);
    socket.on("close", () => {
      cut.resolve(null);
    });
    socket.once("data", (asked) => {
      const key = /Sec-WebSocket-Key: (?<key>\S+)/iu.exec(asked.toString())
        ?.groups?.key;

      const accept = new Bun.CryptoHasher("sha1")
        .update(`${key}${ACCEPT}`)
        .digest("base64");

      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
      );

      if (reads) {
        socket.on("data", constVoid);
      } else {
        socket.pause();
      }
    });
  });

  server.listen(0, "127.0.0.1", () => {
    listening.resolve(
      Schema.decodeUnknownSync(Listening)(server.address()).port
    );
  });

  return {
    url: `ws://127.0.0.1:${await listening.promise}`,
    cut: cut.promise,
    stop: () => {
      server.close();
    },
  };
};

describe("Http.dial, to a hub that goes wrong", () => {
  let closed: Ended;
  let cutAfterMs = Infinity;

  beforeAll(async () => {
    const hub = await hungHub({ reads: true });
    const opened = Promise.withResolvers<null>();
    const ended = Promise.withResolvers<Ended>();

    const line = await dialed(hub.url, {
      opened: () => {
        opened.resolve(null);
      },
      ended: ended.resolve,
    });

    await opened.promise;
    const at = performance.now();
    line.close();
    line.close();
    closed = await ended.promise;
    await hub.cut;
    cutAfterMs = performance.now() - at;
    hub.stop();
  }, 60_000);

  test("cuts a closed socket whose other side never closes it, so none is left open", () => {
    expect(closed.kind).toBe("closed");
    expect(cutAfterMs).toBeLessThan(9000);
  });

  test("drops a socket whose other side reads nothing of what it is sent", async () => {
    const hub = await hungHub({ reads: false });
    const opened = Promise.withResolvers<null>();
    const ended = Promise.withResolvers<Ended>();

    const line = await dialed(hub.url, {
      opened: () => {
        opened.resolve(null);
      },
      ended: ended.resolve,
    });

    await opened.promise;

    for (let i = 0; i < 40; i += 1) {
      line.send("x".repeat(MOST_UNSENT_BYTES / 4));
    }

    const { kind } = await ended.promise;
    expect(kind).toBe("closed");
    hub.stop();
  });

  test("ends as unreachable, and does not throw, with a token no header can hold", async () => {
    const ends = await Promise.all(
      ["a\nb", "a\0b"].map(async (token) => {
        const ended = Promise.withResolvers<Ended>();
        await dialed(
          "ws://127.0.0.1:1",
          { ended: ended.resolve },
          { authorization: `Bearer ${token}` }
        );

        return await ended.promise;
      })
    );

    expect(ends).toEqual([{ kind: "unreachable" }, { kind: "unreachable" }]);
  });
});
