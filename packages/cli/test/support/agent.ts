import { AGENT_PROTOCOL } from "@devbox/machine/workspace.ts";

/** The agent's first line, in the protocol devboxd speaks. */
export const HELLO = JSON.stringify({
  kind: "hello",
  protocol: AGENT_PROTOCOL,
});

/** A JSON value, as a test writes one. */
export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

/** The line an agent sends its half in. */
export const halfLine = (workspace: { readonly [key: string]: Json }) =>
  JSON.stringify({ kind: "workspace", workspace });

/** A workspace agent made up for a test, on a real unix socket. */
export interface FakeAgent {
  readonly lines: string[];
  readonly closed: () => boolean;
  readonly send: (text: string) => void;
  readonly sendRaw: (bytes: Uint8Array) => void;
  /** Stops reading what devboxd sends, as a hung agent does, until `resume`. */
  readonly pause: () => void;
  readonly resume: () => void;
  readonly close: () => void;
}

/**
 * Connects a made-up agent to `socket`. It keeps each line devboxd sends, and with `onLine` answers
 * them, and it sends what it is given whole, however the socket splits it.
 */
export const connectAgent = async (
  socket: string,
  onLine?: (line: string, agent: FakeAgent) => void
) => {
  const lines: string[] = [];
  let buffered = "";
  let closed = false;
  let pending = Buffer.alloc(0);

  const flush = (s: Bun.Socket) => {
    if (pending.length > 0) {
      pending = pending.subarray(Math.max(s.write(pending), 0));
    }
  };

  const s = await Bun.connect({
    unix: socket,
    socket: {
      data: (_, chunk) => {
        buffered += chunk.toString();
        const all = buffered.split("\n");
        buffered = all.pop() ?? "";
        lines.push(...all);

        for (const line of all) {
          onLine?.(line, self);
        }
      },
      drain: flush,
      close: () => {
        closed = true;
      },
      end: () => {
        closed = true;
      },
      error: () => {
        closed = true;
      },
    },
  });

  const sendRaw = (bytes: Uint8Array) => {
    pending = Buffer.concat([pending, bytes]);
    flush(s);
  };

  const self: FakeAgent = {
    lines,
    sendRaw,
    closed: () => closed,
    send: (text) => {
      sendRaw(Buffer.from(`${text}\n`));
    },
    pause: () => {
      s.pause();
    },
    resume: () => {
      s.resume();
    },
    close: () => {
      s.end();
    },
  };

  return self;
};
