import http from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import net from "node:net";
import { PassThrough } from "node:stream";
import type { Duplex } from "node:stream";

import { listen } from "@devbox/machine/listen.ts";
import { Effect, Option, Schema } from "effect";
import { constVoid } from "effect/Function";

/** T3 Code builds its OAuth issuer from Host and honours X-Forwarded-Proto but not X-Forwarded-Host. */
export const rewriteHeaders = (
  headers: IncomingHttpHeaders,
  publicUrl: string
) => {
  if (
    headers["x-forwarded-host"] === undefined &&
    headers["x-forwarded-proto"] === undefined
  ) {
    return headers;
  }

  const url = new URL(publicUrl);

  const forwarded = [headers["x-forwarded-host"]]
    .flat()[0]
    ?.split(",")[0]
    ?.trim();

  return {
    ...headers,
    host: forwarded === undefined || forwarded === "" ? url.host : forwarded,
    "x-forwarded-proto": url.protocol.replace(":", ""),
  } satisfies IncomingHttpHeaders;
};

const ListeningAt = Schema.decodeUnknownOption(
  Schema.Struct({ port: Schema.Number })
);

export const freePort = Effect.callback<number>((resume) => {
  const server = net.createServer();
  server.listen(0, "127.0.0.1", () => {
    const port = Option.match(ListeningAt(server.address()), {
      onNone: () => 0,
      onSome: (address) => address.port,
    });

    server.close(() => {
      resume(Effect.succeed(port));
    });
  });
});

const ONE_CONNECTION_ONLY = /^(?:connection|keep-alive|transfer-encoding):/iu;

const headerLines = ({ rawHeaders }: http.IncomingMessage) =>
  Array.from(
    { length: rawHeaders.length / 2 },
    (_, i) => `${rawHeaders[i * 2]}: ${rawHeaders[i * 2 + 1]}`
  );

const replyHead = (reply: http.IncomingMessage, lines: readonly string[]) =>
  [
    `HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}`,
    ...lines,
    "",
    "",
  ].join("\r\n");

export const proxy = (options: {
  readonly host: string;
  readonly port: number;
  readonly upstream: number;
  readonly publicUrl: string;
}) =>
  Effect.gen(function* () {
    const { host, port, upstream, publicUrl } = options;
    const upgraded = new Set<Duplex>();

    const toT3 = (req: http.IncomingMessage) =>
      http.request({
        host: "127.0.0.1",
        port: upstream,
        method: req.method,
        path: req.url,
        headers: rewriteHeaders(req.headers, publicUrl),
      });

    const server = yield* listen(host, port, (req, res) => {
      const forward = toT3(req);

      forward.on("response", (reply) => {
        res.writeHead(reply.statusCode ?? 502, reply.rawHeaders);
        res.flushHeaders();
        reply.on("error", () => {
          res.destroy();
        });
        reply.pipe(res);
      });
      forward.on("error", () => {
        if (res.headersSent) {
          res.destroy();
        } else {
          res.writeHead(502);
          res.end();
        }
      });
      res.on("close", () => {
        forward.destroy();
      });
      req.pipe(forward);
    });

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const socket of upgraded) {
          socket.destroy();
        }
      })
    );

    server.on("upgrade", (req, socket, head) => {
      const forward = toT3(req);
      const sent = new PassThrough();

      const gone = () => {
        socket.destroy();
      };

      const down = () => {
        socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
      };

      upgraded.add(socket);
      sent.write(head);
      socket.on("end", gone);
      socket.pipe(sent);

      forward.on("upgrade", (reply, t3, first) => {
        socket.off("end", gone);
        socket.write(replyHead(reply, headerLines(reply)), "latin1");
        socket.write(first);
        t3.on("error", gone);
        socket.on("close", () => {
          t3.destroy();
        });
        t3.pipe(socket);
        sent.pipe(t3);
      });
      forward.on("response", (reply) => {
        const lines = headerLines(reply).filter(
          (line) => !ONE_CONNECTION_ONLY.test(line)
        );

        forward.off("error", down);
        forward.on("error", gone);
        socket.write(
          replyHead(reply, [...lines, "Connection: close"]),
          "latin1"
        );
        reply.on("error", gone);
        reply.pipe(socket);
      });
      forward.on("error", down);
      socket.on("error", constVoid);
      socket.on("close", () => {
        upgraded.delete(socket);
        forward.destroy();
      });
      forward.end();
    });
  });
