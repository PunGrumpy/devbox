import { REX_PROTOCOL } from "@devbox/machine/rex-client.ts";
import { Schema } from "effect";

import type { FakeSocket } from "./host.ts";

export const RECONNECT_TOKEN = "made-up-reconnect-token-0123";

export interface FakeProcess {
  /** A string stands for a Rex that words it another way. */
  readonly pid: number | string;
  readonly name: string;
  readonly path?: string;
  readonly argv0?: string;
  readonly script?: string;
  readonly cwd?: string;
}

export interface FakeRecord {
  readonly state: string;
  readonly updated_at: string;
  readonly app?: string;
  readonly kind?: string;
  readonly title?: string;
  readonly msg?: string;
  readonly owner?: { readonly pid: number; readonly name: string };
}

export interface FakeBlock {
  readonly id: string;
  readonly creator?: string;
  readonly foreground?: FakeProcess;
  readonly records?: readonly FakeRecord[];
}

export interface FakeSession {
  readonly id: string;
  readonly label: string;
  readonly blocks: readonly FakeBlock[];
}

export interface FakeRex {
  readonly version: string;
  readonly startedAt: string;
  readonly httpsUrl?: string;
  /** The tailnet name `server.status` gives, or null for a Rex that gives none. */
  readonly dnsName?: string | null;
  readonly sessions: readonly FakeSession[];
  readonly refuse?: number;
  readonly silent?: boolean;
  readonly heard: string[];
}

export const fakeRex = (overrides: Partial<FakeRex> = {}) =>
  ({
    version: "0.1.0-preview.25",
    startedAt: "2026-11-30T08:15:00.123456789Z",
    sessions: [],
    heard: [],
    ...overrides,
  }) satisfies FakeRex;

const Message = Schema.fromJsonString(
  Schema.Struct({
    type: Schema.String,
    id: Schema.optional(Schema.String),
    method: Schema.optional(Schema.String),
    payload: Schema.optional(
      Schema.Struct({
        event_scope: Schema.optional(Schema.String),
        session_id: Schema.optional(Schema.String),
        block_id: Schema.optional(Schema.String),
        method: Schema.optional(Schema.String),
      })
    ),
  })
);

type Message = typeof Message.Type;

const NOISE = [
  JSON.stringify({ type: "event", seq: 1, event: "session_changed" }),
  JSON.stringify({ type: "mystery", reconnect_token: RECONNECT_TOKEN }),
];

const SHELL: FakeProcess = {
  pid: 4100,
  name: "zsh",
  argv0: "-zsh",
  cwd: "/home/agent",
};

const tailscaleOf = (rex: FakeRex) => ({
  state: "running",
  dns_name:
    rex.dnsName === null
      ? undefined
      : (rex.dnsName ?? "edge-7-rex.tail1234.ts.net."),
  account: { login_name: "someone@example.com" },
  https:
    rex.httpsUrl === undefined
      ? { state: "pending" }
      : { state: "available", url: rex.httpsUrl },
});

const answer = (rex: FakeRex, attached: boolean, message: Message) => {
  const payload = message.payload ?? {};
  const session = rex.sessions.find((s) => s.id === payload.session_id);
  const block = session?.blocks.find((b) => b.id === payload.block_id);

  switch (message.method ?? message.type) {
    case "server.version": {
      return {
        rex_version: rex.version,
        platform: "linux_arm64",
        commit: "0000000",
        api_revision: 24,
      };
    }

    case "server.status": {
      return {
        pid: 4000,
        instance_id: "instance-1",
        started_at: rex.startedAt,
        exit_empty: false,
        session_count: rex.sessions.length,
        tailscale: tailscaleOf(rex),
        listeners: [
          {
            endpoint: "unix:///run/user/1000/rex/server.sock",
            transport: "unix",
          },
        ],
      };
    }

    case "session.list":
    case "session.attach_all": {
      if (
        message.method === "session.attach_all" &&
        payload.event_scope !== "session"
      ) {
        return;
      }

      return {
        sessions: rex.sessions.map((s) => ({
          session_id: s.id,
          label: s.label,
        })),
      };
    }

    case "session.list_blocks": {
      if (!attached || session === undefined) {
        return;
      }

      return {
        blocks: session.blocks.map((b) => ({
          block_id: b.id,
          label: "shell",
          creator_name: b.creator ?? "com.superlogical.terminal",
          flavor: `${b.creator ?? "com.superlogical.terminal"}.shell`,
          placement: "placed",
          window_id: "window:1",
          host_id: "host-1",
        })),
      };
    }

    case "block.method": {
      if (block === undefined) {
        break;
      }

      if (payload.method === "process") {
        return {
          last_exit: null,
          child: SHELL,
          foreground: block.foreground ?? SHELL,
          home: "/home/agent",
        };
      }

      if (payload.method === "program_status") {
        return { records: block.records ?? [] };
      }

      break;
    }

    default: {
      break;
    }
  }
};

const heardAs = (message: Message) =>
  message.method === "block.method"
    ? `block.method ${message.payload?.method ?? ""}`
    : (message.method ?? message.type);

export const rexConnection = (rex: FakeRex) => {
  let attached = false;

  return (text: string) => {
    const message = Schema.decodeUnknownSync(Message)(text);

    if (message.type === "hello") {
      return [
        ...NOISE,
        JSON.stringify({
          type: "welcome",
          protocol: REX_PROTOCOL,
          api_revision: 24,
          limits: { max_message_bytes: 1_048_576 },
          client: { id: "client:1", reconnect_token: RECONNECT_TOKEN },
        }),
      ];
    }

    rex.heard.push(heardAs(message));
    const payload = answer(rex, attached, message);

    if (message.method === "session.attach_all" && payload !== undefined) {
      attached = true;
    }

    return [
      ...NOISE,
      JSON.stringify(
        payload === undefined
          ? {
              type: "response",
              id: message.id,
              seq: 0,
              error: { code: "bad_request", message: "no", status: 409 },
            }
          : { type: "response", id: message.id, seq: 0, payload }
      ),
    ];
  };
};

export const playRex = (
  rex: FakeRex,
  socket: FakeSocket,
  protocol: string | undefined
) => {
  if (rex.refuse !== undefined) {
    socket.end({ kind: "refused", status: rex.refuse });

    return;
  }

  socket.open();

  if (protocol !== REX_PROTOCOL) {
    socket.end({ kind: "closed", code: 1002, reason: "protocol error" });

    return;
  }

  if (rex.silent === true) {
    return;
  }

  const reply = rexConnection(rex);
  socket.onSent = (text) => {
    for (const frame of reply(text)) {
      socket.frame(frame);
    }
  };
};

export const serveRex = (unix: string, rex: FakeRex) => {
  const replies = new WeakMap<object, (text: string) => readonly string[]>();

  return Bun.serve({
    unix,
    fetch: (request, server) => {
      if (rex.refuse !== undefined) {
        return Response.json({ error: "not allowed" }, { status: rex.refuse });
      }

      if (request.headers.get("sec-websocket-protocol") !== REX_PROTOCOL) {
        return new Response("no subprotocol", { status: 400 });
      }

      return server.upgrade(request, {
        headers: { "sec-websocket-protocol": REX_PROTOCOL },
      })
        ? undefined
        : new Response("not a WebSocket", { status: 400 });
    },
    websocket: {
      open: (ws) => {
        replies.set(ws, rexConnection(rex));
      },
      message: (ws, text) => {
        for (const frame of replies.get(ws)?.(String(text)) ?? []) {
          ws.send(frame);
        }
      },
    },
  });
};
