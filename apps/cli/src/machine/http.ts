import { Context, Effect, Layer, Option } from "effect";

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
    /** The body of a 2xx answer to a POST, or none for anything else. */
    readonly post: (
      url: string,
      message: {
        readonly body: string;
        readonly contentType: string;
        readonly headers?: Readonly<Record<string, string>>;
      },
      timeoutMs: number
    ) => Effect.Effect<Option.Option<string>>;
    /**
     * The answer to any request, whatever its status, or none when nothing answered in time or the
     * answer was larger than devbox reads.
     */
    readonly request: (
      url: string,
      request: Request,
      timeoutMs: number
    ) => Effect.Effect<Option.Option<Answer>>;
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

          if (!response.ok) {
            return Option.none();
          }

          return await capped(response);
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
  });
}
