import { Option, Schema } from "effect";

import { HubUrl } from "./config.ts";
import { ReportFields } from "./fleet.ts";
import { PublicKey, SignedFields, WORKSPACE_OPS } from "./signed.ts";
import {
  AppStatus,
  Chosen,
  Devbox,
  Installed,
  Rex,
  Run,
  UnitStatus,
} from "./vitals.ts";
import { Up } from "./wire.ts";

/**
 * Where devboxd binds the socket the workspace user's agent connects to. Only root makes a file in
 * its directory. One JSON object per line, each way.
 */
export const WORKSPACE_SOCKET = "/run/devboxd/workspace.sock";

/** The longest line devboxd reads from the agent, in bytes, not counting its newline. */
export const MAX_AGENT_LINE_BYTES = 64 * 1024;

/**
 * The half of a report only the workspace user can read, which the agent sends each minute. Each
 * field as `ReportFields` types it, none optional.
 */
export const WorkspaceHalf = Schema.Struct({
  devbox: Devbox,
  t3: ReportFields.fields.t3,
  platform: ReportFields.fields.platform,
  links: ReportFields.fields.links,
  rex: Schema.NullOr(Rex),
  apps: Schema.Array(AppStatus),
  chosen: Chosen,
  installed: Installed,
  runs: Schema.Array(Run),
  settingUp: Schema.Boolean,
  units: Schema.Array(UnitStatus),
});

export type WorkspaceHalf = typeof WorkspaceHalf.Type;

/** From the agent: its half each minute, or its answer to a request devboxd forwarded. */
export const FromAgent = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("workspace"),
      workspace: WorkspaceHalf,
    }),
    Up,
  ])
);

export type FromAgent = typeof FromAgent.Type;

/**
 * From devboxd: a request it verified and forwards, with the hub key that signed it and the hub it
 * reports to, which an install needs. Only a workspace op is ever forwarded.
 */
export const ToAgent = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String,
    do: Schema.Literals(WORKSPACE_OPS),
    fields: SignedFields,
    key: PublicKey,
    hubUrl: HubUrl,
  })
);

export type ToAgent = typeof ToAgent.Type;

/** One line from the agent: a frame, one too long to parse, or one that is not a `FromAgent`. */
export type AgentLine =
  | { readonly kind: "frame"; readonly frame: FromAgent }
  | { readonly kind: "too-long" }
  | { readonly kind: "unreadable" };

/**
 * What one line from the agent is. A line longer than `MAX_AGENT_LINE_BYTES` is never parsed, so a
 * long line costs devboxd its length and nothing more.
 */
export const agentLine = (line: string) => {
  if (Buffer.byteLength(line) > MAX_AGENT_LINE_BYTES) {
    return { kind: "too-long" } satisfies AgentLine;
  }

  return Option.match(Schema.decodeUnknownOption(FromAgent)(line), {
    onNone: () => ({ kind: "unreadable" }) satisfies AgentLine,
    onSome: (frame) => ({ kind: "frame", frame }) satisfies AgentLine,
  });
};
