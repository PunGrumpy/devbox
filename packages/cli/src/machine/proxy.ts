import http from "node:http";
import type { IncomingHttpHeaders } from "node:http";
import net from "node:net";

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
  Effect.acquireRelease(
    Effect.callback<http.Server>((resume) => {
      const { upstream, publicUrl } = options;

      const toT3 = (req: http.IncomingMessage) =>
        http.request({
          host: "127.0.0.1",
          port: upstream,
          method: req.method,
          path: req.url,
          headers: rewriteHeaders(req.headers, publicUrl),
        });

      const server = http.createServer((req, res) => {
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

      server.on("upgrade", (req, socket, head) => {
        const forward = toT3(req);

        forward.on("upgrade", (reply, t3, first) => {
          socket.write(replyHead(reply, headerLines(reply)), "latin1");
          socket.write(first);
          t3.write(head);
          t3.on("error", () => {
            socket.destroy();
          });
          socket.on("close", () => {
            t3.destroy();
          });
          t3.pipe(socket).pipe(t3);
        });
        forward.on("response", (reply) => {
          const lines = headerLines(reply).filter(
            (line) => !ONE_CONNECTION_ONLY.test(line)
          );

          socket.write(
            replyHead(reply, [...lines, "Connection: close"]),
            "latin1"
          );
          reply.on("error", () => {
            socket.destroy();
          });
          reply.pipe(socket);
        });
        forward.on("error", () => {
          socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
        });
        socket.on("error", constVoid);
        socket.on("close", () => {
          forward.destroy();
        });
        forward.end();
      });
      server.once("error", (error) => {
        resume(Effect.die(error));
      });
      server.listen(options.port, options.host, () => {
        resume(Effect.succeed(server));
      });
    }),
    (server) =>
      Effect.callback((resume) => {
        server.closeAllConnections();
        server.close(() => {
          resume(Effect.void);
        });
      })
  );
