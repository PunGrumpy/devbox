import { Context, Effect, Layer, Option, Schema } from "effect";

export interface Fetched {
  readonly body: string;
  readonly ms: number;
}

export interface Request {
  readonly method: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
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
  readonly ended: (end: Ended) => void;
}

export interface Dialed {
  readonly headers?: Readonly<Record<string, string>>;
  readonly protocol?: string;
}

export interface Line {
  readonly send: (text: string) => void;
  readonly close: () => void;
}

const OPEN_MS = 15_000;

const textOf = Schema.decodeUnknownOption(Schema.String);

const REFUSED = /Expected 101 status code: (?<status>\d{3})/u;

const MAX_ANSWER_BYTES = 1024 * 1024;

const capped = async (response: Response) => {
  if (Number(response.headers.get("content-length") ?? 0) > MAX_ANSWER_BYTES) {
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

      if (size > MAX_ANSWER_BYTES) {
        throw new Error(`the answer is past ${MAX_ANSWER_BYTES} bytes`);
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
    /** Opens a WebSocket, which tells `listener` what happens to it until it ends. */
    readonly dial: (
      url: string,
      options: Dialed,
      listener: Listener
    ) => Effect.Effect<Line>;
  }
>()("devbox/machine/Http") {
  static readonly layer = Layer.succeed(Http, {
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
      Effect.promise(async () => {
        try {
          const response = await fetch(url, {
            body,
            method: "POST",
            headers: { ...headers, "content-type": contentType },
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          });

          const answer = await capped(response);

          return Option.map(answer, (text) => ({
            status: response.status,
            body: text,
          }));
        } catch {
          return Option.none();
        }
      }),
    request: (url, { method, headers = {}, body }, timeoutMs) =>
      Effect.promise(async () => {
        try {
          const response = await fetch(url, {
            method,
            headers,
            body,
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          });

          const answer = await capped(response);

          return Option.map(answer, (text) => ({
            status: response.status,
            body: text,
          }));
        } catch {
          return Option.none();
        }
      }),
    dial: (url, { headers, protocol }, listener) =>
      Effect.sync(() => {
        const socket = new WebSocket(url, {
          headers,
          protocols: protocol === undefined ? undefined : [protocol],
        });

        let opened = false;
        let status: number | undefined;
        let ended = false;

        const timer = setTimeout(() => {
          socket.close();
        }, OPEN_MS);

        socket.addEventListener("open", () => {
          opened = true;
          clearTimeout(timer);
          listener.opened();
        });
        socket.addEventListener("message", (event) => {
          Option.map(textOf(event.data), listener.frame);
        });
        socket.addEventListener("error", (event) => {
          const refused = REFUSED.exec(event.message)?.groups?.status;
          status = refused === undefined ? status : Number(refused);
        });
        socket.addEventListener("close", (event) => {
          clearTimeout(timer);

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
          send: (text) => {
            socket.send(text);
          },
          close: () => {
            clearTimeout(timer);
            socket.close();
          },
        } satisfies Line;
      }),
  });
}
