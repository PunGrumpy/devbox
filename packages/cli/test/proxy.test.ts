import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { Effect, Exit, Scope } from "effect";

import { freePort, proxy, rewriteHeaders } from "../src/machine/proxy.ts";
import { bareT3, dial, proxyTo, soon } from "./support/sockets.ts";

describe("rewriteHeaders", () => {
  const PUBLIC = "https://edge-7.example.com";

  test("requests from this machine keep their own Host", () => {
    const headers = { host: "127.0.0.1:3773" };
    expect(rewriteHeaders(headers, PUBLIC)).toBe(headers);
  });

  test("requests through an edge proxy get the public host and scheme", () => {
    expect(
      rewriteHeaders(
        { host: "172.16.0.9:3773", "x-forwarded-proto": "http" },
        PUBLIC
      )
    ).toEqual({
      host: "edge-7.example.com",
      "x-forwarded-proto": "https",
    });
  });

  test("an edge X-Forwarded-Host wins over the flag", () => {
    expect(
      rewriteHeaders(
        { host: "10.0.0.1", "x-forwarded-host": "alias.example.com" },
        PUBLIC
      ).host
    ).toBe("alias.example.com");
  });

  test("a chained or empty X-Forwarded-Host still gives one valid Host", () => {
    const first = rewriteHeaders(
      {
        host: "10.0.0.1",
        "x-forwarded-host": "edge1.example.com, edge2.example.com",
      },
      PUBLIC
    );

    expect(first.host).toBe("edge1.example.com");

    const empty = rewriteHeaders(
      { host: "10.0.0.1", "x-forwarded-host": "" },
      PUBLIC
    );

    expect(empty.host).toBe(new URL(PUBLIC).host);
  });
});

const startProxyFixture = async () => {
  const upstream = Bun.serve<string | null>({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req, server) =>
      server.upgrade(req, { data: req.headers.get("host") })
        ? undefined
        : Response.json({
            host: req.headers.get("host"),
            proto: req.headers.get("x-forwarded-proto"),
            path: new URL(req.url).pathname,
          }),
    websocket: {
      message: (ws, msg) => {
        ws.send(`${ws.data}:${String(msg)}`);
      },
    },
  });

  const upstreamPort = upstream.port;

  if (upstreamPort === undefined) {
    throw new Error("expected upstream server port");
  }

  const scope = await Effect.runPromise(Scope.make());
  const port = await Effect.runPromise(freePort);

  await Effect.runPromise(
    proxy({
      port,
      host: "127.0.0.1",
      upstream: upstreamPort,
      publicUrl: "http://example.test",
    }).pipe(Scope.provide(scope))
  );

  return { upstream, scope, port };
};

describe("the in-process proxy", () => {
  let fixture: Awaited<ReturnType<typeof startProxyFixture>> | undefined;

  beforeAll(async () => {
    fixture = await startProxyFixture();
  });

  afterAll(async () => {
    if (fixture !== undefined) {
      await Effect.runPromise(Scope.close(fixture.scope, Exit.void));
      await fixture.upstream.stop(true);
    }
  });

  const proxyPort = () => {
    if (fixture === undefined) {
      throw new Error("proxy fixture not initialized");
    }

    return fixture.port;
  };

  test("forwards HTTP and rewrites Host for edge traffic", async () => {
    const port = proxyPort();
    const localRes = await fetch(`http://127.0.0.1:${port}/a?b=1`);
    const local = await localRes.json();

    expect(local).toEqual({
      host: `127.0.0.1:${port}`,
      proto: null,
      path: "/a",
    });

    const edgeRes = await fetch(
      `http://127.0.0.1:${port}/.well-known/oauth-protected-resource`,
      {
        headers: { "x-forwarded-proto": "https" },
      }
    );

    const edge = await edgeRes.json();

    expect(edge).toEqual({
      host: "example.test",
      proto: "http",
      path: "/.well-known/oauth-protected-resource",
    });
  });

  test("passes WebSocket upgrades through with the rewritten Host", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${proxyPort()}/ws`, {
      headers: { "x-forwarded-proto": "https" },
    });

    const { promise, resolve, reject } = Promise.withResolvers<string>();

    ws.addEventListener("open", () => {
      ws.send("ping");
    });
    ws.addEventListener("message", (event) => {
      resolve(String(event.data));
    });
    ws.addEventListener("error", () => {
      reject(new Error("websocket failed"));
    });

    const reply = await promise;

    ws.close();
    expect(reply).toBe("example.test:ping");
  });

  test("answers 502 when T3 is down", async () => {
    const deadPort = await Effect.runPromise(freePort);
    const scope2 = await Effect.runPromise(Scope.make());
    const port2 = await Effect.runPromise(freePort);

    await Effect.runPromise(
      proxy({
        host: "127.0.0.1",
        port: port2,
        upstream: deadPort,
        publicUrl: "http://example.test",
      }).pipe(Scope.provide(scope2))
    );

    const res = await fetch(`http://127.0.0.1:${port2}/`);
    expect(res.status).toBe(502);
    await Effect.runPromise(Scope.close(scope2, Exit.void));
  });
});

const PUBLIC = "https://edge-7.example.com";

const get = (path: string) =>
  `GET ${path} HTTP/1.1\r\nhost: 10.0.0.1:3773\r\nx-forwarded-proto: https\r\n\r\n`;

const handshake = (path: string) =>
  `${get(path).trimEnd()}\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n`;

const between = async (
  run: (
    t3: Awaited<ReturnType<typeof bareT3>>,
    behind: Awaited<ReturnType<typeof proxyTo>>
  ) => Promise<void>
) => {
  const t3 = await bareT3();
  const behind = await proxyTo(t3.port, PUBLIC);

  try {
    await run(t3, behind);
  } finally {
    t3.die();
    await behind.stop();
  }
};

describe("a connection through the proxy", () => {
  test("a reply T3 Code dies in the middle of is cut for the client too, not left open", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, get("/files"));
      const asked = await t3.asked("/files");
      asked.socket.write("HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\nhalf");
      expect(await soon(() => client.text().endsWith("half"))).toBe(true);

      asked.socket.destroy();

      expect(await soon(client.over)).toBe(true);
      expect(client.text()).toEndWith("half");
      client.socket.destroy();
    });
  });

  test("a reply that ends in a reset never looks whole to the client", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, get("/files"));
      const asked = await t3.asked("/files");
      asked.socket.write(
        "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n4\r\nhalf\r\n"
      );
      expect(await soon(() => client.text().endsWith("half\r\n"))).toBe(true);

      asked.socket.resetAndDestroy();

      expect(await soon(client.over)).toBe(true);
      expect(client.text()).toEndWith("4\r\nhalf\r\n");
      client.socket.destroy();
    });
  });

  test("a request ends at T3 Code when its client leaves, before an answer and in the middle of one", async () => {
    await between(async (t3, { port }) => {
      const early = dial(port, get("/early"));
      const late = dial(port, get("/late"));

      const upload = dial(
        port,
        "POST /upload HTTP/1.1\r\nhost: a\r\ncontent-length: 100\r\n\r\nhalf"
      );

      const asked = [await t3.asked("/early"), await t3.asked("/late")];
      const uploaded = await t3.asked("/upload");
      asked[1]?.socket.write(
        "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n4\r\nhalf\r\n"
      );
      expect(await soon(() => late.text().endsWith("half\r\n"))).toBe(true);
      expect(await soon(() => uploaded.text().endsWith("half"))).toBe(true);

      for (const { socket } of [early, late, upload]) {
        socket.destroy();
      }

      expect(
        await soon(() => [...asked, uploaded].every((end) => end.over()))
      ).toBe(true);
    });
  });

  test("a client sees that T3 Code answered before the first byte of the body comes", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, get("/mcp"));
      const asked = await t3.asked("/mcp");
      asked.socket.write(
        "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n"
      );

      expect(
        await soon(() =>
          client.text().includes("content-type: text/event-stream")
        )
      ).toBe(true);
      client.socket.destroy();
    });
  });

  test("a WebSocket gets 502 while T3 Code is down", async () => {
    await between(async (t3, { port }) => {
      t3.die();

      const client = dial(port, handshake("/ws"));

      expect(await soon(client.over)).toBe(true);
      expect(client.text()).toStartWith("HTTP/1.1 502 ");
      client.socket.destroy();
    });
  });

  test("a connection whose WebSocket T3 Code refused carries no request past the Host rewrite", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, handshake("/ws"));
      const asked = await t3.asked("/ws");
      expect(asked.text()).toContain("host: edge-7.example.com\r\n");
      asked.socket.write(
        "HTTP/1.1 401 Unauthorized\r\nwww-authenticate: Bearer\r\ncontent-length: 7\r\n\r\nexpired"
      );
      expect(await soon(() => client.text().endsWith("expired"))).toBe(true);
      expect(client.text()).toStartWith("HTTP/1.1 401 Unauthorized\r\n");
      expect(client.text()).toContain("www-authenticate: Bearer\r\n");

      client.socket.write(get("/oauth"));

      expect(await soon(client.over)).toBe(true);
      expect(t3.ends.map((end) => end.text()).join("")).not.toContain("/oauth");
      client.socket.destroy();
    });
  });

  test("a refusal T3 Code breaks off is cut for the client too, with nothing added to it", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, handshake("/ws"));
      const asked = await t3.asked("/ws");
      asked.socket.write(
        "HTTP/1.1 401 Unauthorized\r\ncontent-length: 100\r\n\r\nhalf"
      );
      expect(await soon(() => client.text().endsWith("half"))).toBe(true);

      asked.socket.resetAndDestroy();

      expect(await soon(client.over)).toBe(true);
      expect(client.text()).toEndWith("half");
      client.socket.destroy();
    });
  });

  test("a WebSocket whose client leaves before T3 Code answers ends at T3 Code", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, handshake("/ws"));
      const asked = await t3.asked("/ws");

      client.socket.destroy();

      expect(await soon(asked.over)).toBe(true);
    });
  });

  test("what a client sends before T3 Code takes its WebSocket still reaches T3 Code", async () => {
    await between(async (t3, { port }) => {
      const client = dial(port, `${handshake("/ws")}very `);
      const asked = await t3.asked("/ws");
      client.socket.write("early");
      asked.socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\nhello"
      );

      expect(await soon(() => asked.text().endsWith("very early"))).toBe(true);
      expect(await soon(() => client.text().endsWith("hello"))).toBe(true);
      client.socket.destroy();
    });
  });

  test("stops while a WebSocket client that went to sleep holds its connection", async () => {
    const t3 = await bareT3();
    const behind = await proxyTo(t3.port, PUBLIC);
    const client = dial(behind.port, handshake("/ws"));
    const asked = await t3.asked("/ws");
    asked.socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n"
    );
    expect(await soon(() => client.text().endsWith("\r\n\r\n"))).toBe(true);

    const stopping = behind.stop().then(() => "stopped");

    const first = await Promise.race([
      stopping,
      Bun.sleep(1000).then(() => "still stopping"),
    ]);

    expect(first).toBe("stopped");
    expect(await soon(asked.over)).toBe(true);
    client.socket.destroy();
    t3.die();
    await stopping;
  });
});
