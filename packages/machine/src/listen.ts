import http from "node:http";

import { Effect, Schema } from "effect";

export class ListenFailed extends Schema.TaggedError<ListenFailed>()(
  "ListenFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const BASE = "http://localhost";

/**
 * An HTTP server on `host:port` for as long as the scope lasts. It answers 400 itself to a request
 * for what is no URL, such as `//`, so `handle` can parse the address of any request it gets. Every
 * answer carries `headers`, but for those `handle` writes itself.
 */
export const listen = (
  host: string,
  port: number,
  handle: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  headers: Readonly<Record<string, string>> = {}
) =>
  Effect.acquireRelease(
    Effect.callback<http.Server, ListenFailed>((resume) => {
      const server = http.createServer((req, res) => {
        for (const [name, value] of Object.entries(headers)) {
          res.setHeader(name, value);
        }

        if (URL.canParse(req.url ?? "/", BASE)) {
          handle(req, res);
        } else {
          res.writeHead(400, { connection: "close" });
          res.end();
        }
      });

      server.once("error", (error: NodeJS.ErrnoException) => {
        resume(
          Effect.fail(
            new ListenFailed({
              message: `cannot listen on ${host}:${port}: ${error.code ?? error.message}`,
              hint: "pass another --port, or an address this machine has to --host",
            })
          )
        );
      });
      server.listen(port, host, () => {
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

/** The first value of a request header. */
export const header = (req: http.IncomingMessage, name: string) => {
  const value = req.headers[name];

  return Array.isArray(value) ? value[0] : value;
};

/** Writes a web response, each of its cookies in a `set-cookie` of its own. */
export const sendResponse = async (
  res: http.ServerResponse,
  response: Response
) => {
  const headers: http.OutgoingHttpHeaders = Object.fromEntries(
    response.headers
  );

  const cookies = response.headers.getSetCookie();

  if (cookies.length > 0) {
    headers["set-cookie"] = cookies;
  }

  res.writeHead(response.status, headers);
  res.end(new Uint8Array(await response.arrayBuffer()));
};

/** The body as text, or null once it grows past `limit` bytes, which are all that is ever read. */
export const readBody = async (req: http.IncomingMessage, limit: number) => {
  if (Number(header(req, "content-length") ?? 0) > limit) {
    return null;
  }

  const { promise, resolve } = Promise.withResolvers<string | null>();
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (chunk: Buffer) => {
    size += chunk.byteLength;

    if (size > limit) {
      req.removeAllListeners("data");
      resolve(null);
    } else {
      chunks.push(chunk);
    }
  });
  req.on("end", () => {
    resolve(Buffer.concat(chunks).toString("utf-8"));
  });
  req.on("error", () => {
    resolve(null);
  });

  return await promise;
};
