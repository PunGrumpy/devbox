import { Context, Effect, Layer, Option, Schema } from "effect";
import { constVoid } from "effect/Function";

export interface Fetched {
  readonly body: string;
  readonly ms: number;
}

export interface Request {
  readonly method: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  /** The most bytes of an answer to read, 1 MiB when not given. */
  readonly mostBytes?: number;
}

/** What a server answered, whatever the status. */
export interface Answer {
  readonly status: number;
  readonly body: string;
}

const OK_MIN = 200;
const OK_MAX = 299;

/** The body of a 2xx answer, or none for any other answer or none at all. */
export const okBody = (answer: Option.Option<Answer>) =>
  Option.flatMap(answer, ({ status, body }) =>
    status >= OK_MIN && status <= OK_MAX ? Option.some(body) : Option.none()
  );

/** How a WebSocket ended: refused with an HTTP status, never opened, or closed after it opened. */
export type Ended =
  | { readonly kind: "refused"; readonly status: number }
  | { readonly kind: "unreachable" }
  | { readonly kind: "closed"; readonly code: number; readonly reason: string };

/** What a WebSocket tells whoever dialed it. `ended` comes once, last. */
export interface Listener {
  readonly opened: () => void;
  readonly frame: (text: string) => void;
  /** The other side answered a ping. */
  readonly ponged?: () => void;
  readonly ended: (end: Ended) => void;
}

export interface Dialed {
  readonly headers?: Readonly<Record<string, string>>;
  readonly protocol?: string;
}

export interface Line {
  readonly send: (text: string) => void;
  /** Asks the other side's server for a pong, once the socket is open. */
  readonly ping: () => void;
  readonly close: () => void;
}

const OPEN_MS = 15_000;

const CLOSE_MS = 5000;

/** The most a socket holds that the other side has not taken yet. One past it is dropped. */
export const MOST_UNSENT_BYTES = 4 * 1024 * 1024;

const NOT_OPENED: Line = {
  send: constVoid,
  ping: constVoid,
  close: constVoid,
};

const socketTo = (url: string, { headers, protocol }: Dialed) => {
  try {
    return new WebSocket(url, {
      headers,
      protocols: protocol === undefined ? undefined : [protocol],
    });
  } catch {
    return null;
  }
};

const textOf = Schema.decodeUnknownOption(Schema.String);

const REFUSED = /Expected 101 status code: (?<status>\d{3})/u;

const MAX_ANSWER_BYTES = 1024 * 1024;

const capped = async (response: Response, most = MAX_ANSWER_BYTES) => {
  if (Number(response.headers.get("content-length") ?? 0) > most) {
    return Option.none<string>();
  }

  if (response.body === null) {
    return Option.some("");
  }

  const chunks: Uint8Array[] = [];
  let size = 0;

  const sink = new WritableStream<Uint8Array>({
    write: (chunk) => {
      size += chunk.byteLength;

      if (size > most) {
        throw new Error(`the answer is past ${most} bytes`);
      }

      chunks.push(chunk);
    },
  });

  try {
    await response.body.pipeTo(sink);
  } catch {
    return Option.none<string>();
  }

  return Option.some(Buffer.concat(chunks).toString("utf-8"));
};

const request = (
  url: string,
  { method, headers = {}, body, mostBytes }: Request,
  timeoutMs: number
) =>
  Effect.promise(async () => {
    try {
      const response = await fetch(url, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });

      const answer = await capped(response, mostBytes);

      return Option.map(answer, (text) => ({
        status: response.status,
        body: text,
      }));
    } catch {
      return Option.none();
    }
  });

export class Http extends Context.Service<
  Http,
  {
    /** The body of a 200 answer and how long it took, or none for anything else. */
    readonly fetchText: (
      url: string,
      timeoutMs: number
    ) => Effect.Effect<Option.Option<Fetched>>;
    /**
     * The answer to a POST, whatever its status, or none when nothing answered in time or the answer
     * was larger than devbox reads.
     */
    readonly post: (
      url: string,
      message: {
        readonly body: string;
        readonly contentType: string;
        readonly headers?: Readonly<Record<string, string>>;
      },
      timeoutMs: number
    ) => Effect.Effect<Option.Option<Answer>>;
    /**
     * The answer to any request, whatever its status, or none when nothing answered in time or the
     * answer was larger than devbox reads.
     */
    readonly request: (
      url: string,
      request: Request,
      timeoutMs: number
    ) => Effect.Effect<Option.Option<Answer>>;
    /**
     * Opens a WebSocket, which tells `listener` what happens to it until it ends. One with a URL or
     * a header that cannot be sent ends as unreachable. A closed one whose other side does not close
     * it too within seconds is cut, and so is one that takes nothing of what it is sent.
     */
    readonly dial: (
      url: string,
      options: Dialed,
      listener: Listener
    ) => Effect.Effect<Line>;
  }
>()("devbox/machine/Http") {
  static readonly layer = Layer.succeed(Http, {
    request,
    fetchText: (url, timeoutMs) =>
      Effect.promise(async () => {
        const started = performance.now();

        try {
          const response = await fetch(url, {
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          });

          if (response.status !== 200) {
            return Option.none();
          }

          const body = await capped(response);

          return Option.map(body, (text) => ({
            body: text,
            ms: Math.round(performance.now() - started),
          }));
        } catch {
          return Option.none();
        }
      }),
    post: (url, { body, contentType, headers = {} }, timeoutMs) =>
      request(
        url,
        {
          method: "POST",
          headers: { ...headers, "content-type": contentType },
          body,
        },
        timeoutMs
      ),
    dial: (url, options, listener) =>
      Effect.sync(() => {
        const socket = socketTo(url, options);

        if (socket === null) {
          queueMicrotask(() => {
            listener.ended({ kind: "unreachable" });
          });

          return NOT_OPENED;
        }

        let opened = false;
        let status: number | undefined;
        let ended = false;

        let cutting: NodeJS.Timeout | undefined;

        const timer = setTimeout(() => {
          socket.close();
        }, OPEN_MS);

        const close = () => {
          clearTimeout(timer);

          if (ended || cutting !== undefined) {
            return;
          }

          cutting = setTimeout(() => {
            socket.terminate();
          }, CLOSE_MS);
          socket.close();
        };

        socket.addEventListener("open", () => {
          opened = true;
          clearTimeout(timer);
          listener.opened();
        });
        socket.addEventListener("message", (event) => {
          Option.map(textOf(event.data), listener.frame);
        });
        socket.addEventListener("pong", () => {
          listener.ponged?.();
        });
        socket.addEventListener("error", (event) => {
          const refused = REFUSED.exec(event.message)?.groups?.status;
          status = refused === undefined ? status : Number(refused);
        });
        socket.addEventListener("close", (event) => {
          clearTimeout(timer);
          clearTimeout(cutting);

          if (ended) {
            return;
          }

          ended = true;

          if (opened) {
            listener.ended({
              kind: "closed",
              code: event.code,
              reason: event.reason,
            });
          } else if (status === undefined) {
            listener.ended({ kind: "unreachable" });
          } else {
            listener.ended({ kind: "refused", status });
          }
        });

        return {
          close,
          send: (text) => {
            socket.send(text);

            if (socket.bufferedAmount > MOST_UNSENT_BYTES) {
              socket.terminate();
            }
          },
          ping: () => {
            socket.ping();
          },
        } satisfies Line;
      }),
  });
}
