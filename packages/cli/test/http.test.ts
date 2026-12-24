import { describe, expect, test } from "bun:test";

import { Http } from "@devbox/machine/http.ts";
import { Effect, Option } from "effect";

const fetchText = async (url: string) =>
  await Effect.runPromise(
    Effect.gen(function* () {
      const http = yield* Http;

      return yield* http.fetchText(url, 2000);
    }).pipe(Effect.provide(Http.layer))
  );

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
