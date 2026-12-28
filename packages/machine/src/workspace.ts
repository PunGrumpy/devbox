import path from "node:path";

import { Effect, FileSystem, Option, Schema } from "effect";

import { HubUrl } from "./config.ts";
import { Host } from "./host.ts";
import { PublicKey } from "./signed.ts";
import { MAX_WORKSPACE_FRAME_BYTES } from "./wire.ts";

/**
 * Where devboxd binds the socket the workspace user's agent connects to. Only root makes a file in
 * its directory. One JSON object per line, each way.
 */
export const WORKSPACE_SOCKET = "/run/devboxd/workspace.sock";

/**
 * The file that names the workspace user devboxd carries, under the system's `etc`: the name and a
 * newline, `root:root 0644`, so that user's own devbox can read it. `enroll` writes it, and devboxd
 * writes it again from `daemon.json` each time it starts.
 */
export const carriedUserFile = (etc: string) =>
  path.join(etc, "devbox", "workspace");

/**
 * Whether devboxd carries this machine for the user this process runs as: `carriedUserFile` names
 * them. A file that is not there, that cannot be read, or that names another user carries no one
 * here.
 */
export const carriesThisUser = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const named = yield* fs
    .readFileString(carriedUserFile(host.etc))
    .pipe(Effect.option);

  return Option.exists(named, (text) => text.trim() === host.user);
});

/**
 * The protocol of the lines devboxd and the agent trade, which the agent names in its first line.
 * It changes only when the lines do: the hello, the half's frame, an answer, or `ToAgent`. A new
 * field in the half, a new option on a request and a new workspace op leave it as it is.
 */
export const AGENT_PROTOCOL = 1;

/**
 * The one JSON line `devbox workspace adopt --check` prints: the protocol the user's devbox speaks,
 * whether its spoke took requests from the hub, whether its record names a spoke at all, and whether
 * there is a record, without which `adopt` has nothing to write the agent's unit from. A devbox from
 * before `recorded` leaves it out.
 */
export const AdoptCheck = Schema.Struct({
  protocol: Schema.Number,
  spokeTookHub: Schema.Boolean,
  spoke: Schema.Boolean,
  recorded: Schema.optionalKey(Schema.Boolean),
});

export type AdoptCheck = typeof AdoptCheck.Type;

/**
 * The longest line devboxd reads from the agent, in bytes, not counting its newline. A half's line
 * becomes a frame of the same length, so it is the frame's cap.
 */
export const MAX_AGENT_LINE_BYTES = MAX_WORKSPACE_FRAME_BYTES;

const Opaque = Schema.Record(Schema.String, Schema.Unknown);

const OpaqueFrame = Schema.fromJsonString(
  Schema.Struct({ kind: Schema.Literal("workspace"), workspace: Opaque })
);

/**
 * From the agent. Its first line is a hello naming the protocol it speaks, a shape that never
 * changes. After it come its half each minute, which devboxd reads as any JSON object and decodes no
 * field of, and its answers to the requests devboxd forwarded.
 */
export const FromAgent = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal("hello"), protocol: Schema.Int }),
    Schema.Struct({ kind: Schema.Literal("workspace"), workspace: Opaque }),
    Schema.Struct({
      id: Schema.String,
      status: Schema.Number,
      body: Schema.String,
    }),
  ])
);

export type FromAgent = typeof FromAgent.Type;

/**
 * From devboxd: a request it verified, as its signed body byte for byte, the hub key that signed it,
 * and the hub it reports to, which an install needs. The agent reads the request from the body with
 * its own build's parser, so a field devboxd's build does not know reaches it.
 */
export const ToAgent = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String,
    body: Schema.String,
    key: PublicKey,
    hubUrl: HubUrl,
  })
);

export type ToAgent = typeof ToAgent.Type;

/**
 * One line from the agent: its hello, the frame its half makes for the hub, or its answer. Or one
 * too long to parse, a half whose frame is longer than the hub reads, or one that is none of these.
 */
export type AgentLine =
  | { readonly kind: "hello"; readonly protocol: number }
  | { readonly kind: "half"; readonly frame: string }
  | {
      readonly kind: "answer";
      readonly answer: {
        readonly id: string;
        readonly status: number;
        readonly body: string;
      };
    }
  | { readonly kind: "too-long" }
  | { readonly kind: "half-too-long" }
  | { readonly kind: "unreadable" };

export const bytesOf = (text: string) => new TextEncoder().encode(text).length;

const halfLine = (workspace: typeof Opaque.Type) => {
  const frame = Schema.encodeSync(OpaqueFrame)({
    kind: "workspace",
    workspace,
  });

  return bytesOf(frame) > MAX_WORKSPACE_FRAME_BYTES
    ? ({ kind: "half-too-long" } satisfies AgentLine)
    : ({ kind: "half", frame } satisfies AgentLine);
};

/**
 * What one line from the agent is. A line longer than `MAX_AGENT_LINE_BYTES` is never parsed, so a
 * long line costs devboxd its length and nothing more. A half becomes the frame devboxd sends the
 * hub, written by devboxd, checked against `MAX_WORKSPACE_FRAME_BYTES`, with its fields as the agent
 * sent them.
 */
export const agentLine = (line: string) => {
  if (bytesOf(line) > MAX_AGENT_LINE_BYTES) {
    return { kind: "too-long" } satisfies AgentLine;
  }

  return Option.match(Schema.decodeUnknownOption(FromAgent)(line), {
    onNone: () => ({ kind: "unreadable" }) satisfies AgentLine,
    onSome: (said) => {
      if ("id" in said) {
        return { kind: "answer", answer: said } satisfies AgentLine;
      }

      return said.kind === "hello"
        ? ({ kind: "hello", protocol: said.protocol } satisfies AgentLine)
        : halfLine(said.workspace);
    },
  });
};
