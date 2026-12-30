import { Schema } from "effect";

import { ReportFields } from "./fleet.ts";
import { Inventory } from "./inventory.ts";
import { Storage } from "./storage.ts";
import {
  Account,
  AppStatus,
  Backup,
  BackupSetup,
  Chosen,
  Copying,
  Devbox,
  Doctor,
  DotfilesHere,
  Installed,
  Os,
  OtherAgents,
  Rex,
  Run,
  SkillsHere,
  T3Work,
  UnitStatus,
  Users,
} from "./vitals.ts";

/**
 * What the hub sends a spoke over its socket. The same two steps as `GET /api/challenge` and
 * `POST /api/do`: ask for a nonce, then send a request signed with it, verbatim.
 */
export const Down = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ id: Schema.String, ask: Schema.Literal("challenge") }),
    Schema.Struct({
      id: Schema.String,
      ask: Schema.Literal("do"),
      body: Schema.String,
      key: Schema.String,
      signature: Schema.String,
    }),
  ])
);

export type Down = typeof Down.Type;

/** A spoke's answer to the `Down` frame with the same id: a nonce, or the reply to a signed request. */
export const Up = Schema.Union([
  Schema.Struct({ id: Schema.String, nonce: Schema.String }),
  Schema.Struct({
    id: Schema.String,
    status: Schema.Number,
    body: Schema.String,
  }),
]);

export type Up = typeof Up.Type;

/** Any frame a spoke sends: its report, each minute, or an answer. */
export const FromSpoke = Schema.fromJsonString(
  Schema.Union([ReportFields, Up])
);

export type FromSpoke = typeof FromSpoke.Type;

/**
 * The most of one frame a hub reads, but for a report, a `HostFrame` or a `WorkspaceFrame`. A
 * spoke keeps its report under this, so a hub too old to read a longer one still keeps it.
 */
export const MAX_FRAME_BYTES = 12 * 1024;

/**
 * A machine's inventory, which a spoke sends in a frame of its own, apart from its report: the
 * Worker keeps the report on the socket, where an inventory does not fit, and keeps this in its
 * storage instead.
 */
export const HostFrame = Schema.fromJsonString(
  Schema.Struct({ kind: Schema.Literal("host"), host: Inventory })
);

export type HostFrame = typeof HostFrame.Type;

/**
 * The most of a `HostFrame` the hub reads. One that is longer is passed over whole, and the socket
 * it came on stays open.
 */
export const MAX_HOST_FRAME_BYTES = 256 * 1024;

/**
 * The most of a `WorkspaceFrame` the hub reads. The hub keeps the half in its storage, not on the
 * socket, so this is its own cap, and one that is longer is passed over with the socket left open.
 */
export const MAX_WORKSPACE_FRAME_BYTES = 32 * 1024;

/**
 * The half of a report only the workspace user can read, which the agent sends each minute, as the
 * hub and the agent read it. Each field as `ReportFields` types it, and every one optional, so a hub
 * and an agent of different builds read each other's. A field is added optional and never changes
 * type. It holds none of devboxd's own fields, so a half can set none of them.
 */
export const WorkspaceHalf = Schema.Struct({
  devbox: Schema.optionalKey(Devbox),
  t3: Schema.optionalKey(ReportFields.fields.t3),
  platform: Schema.optionalKey(ReportFields.fields.platform),
  links: Schema.optionalKey(ReportFields.fields.links),
  rex: Schema.optionalKey(Schema.NullOr(Rex)),
  apps: Schema.optionalKey(Schema.Array(AppStatus)),
  chosen: Schema.optionalKey(Chosen),
  installed: Schema.optionalKey(Installed),
  runs: Schema.optionalKey(Schema.Array(Run)),
  settingUp: Schema.optionalKey(Schema.Boolean),
  units: Schema.optionalKey(Schema.Array(UnitStatus)),
  backup: Schema.optionalKey(Backup),
  t3Work: Schema.optionalKey(T3Work),
  otherAgents: Schema.optionalKey(OtherAgents),
  accounts: Schema.optionalKey(Schema.Array(Account)),
  copying: Schema.optionalKey(Copying),
  os: Schema.optionalKey(Os),
  doctor: Schema.optionalKey(Doctor),
  users: Schema.optionalKey(Users),
  backupSetup: Schema.optionalKey(BackupSetup),
  storage: Schema.optionalKey(Storage),
  dotfiles: Schema.optionalKey(Schema.NullOr(DotfilesHere)),
  skills: Schema.optionalKey(SkillsHere),
});

export type WorkspaceHalf = typeof WorkspaceHalf.Type;

/** The frame devboxd sends the hub with a half in it, as the host travels in a `HostFrame`. */
export const WorkspaceFrame = Schema.fromJsonString(
  Schema.Struct({ kind: Schema.Literal("workspace"), workspace: WorkspaceHalf })
);

/** The most a socket's attachment holds in the Worker, counted as V8 serializes it. */
export const MAX_ATTACHMENT_BYTES = 16 * 1024;

const MAX_KEPT_REPORT_BYTES = MAX_ATTACHMENT_BYTES - 512;

const JSON_STRING = /"(?:[^"\\]|\\.)*"/gu;
const WIDE = /[Ā-\u{10FFFF}]|\\u/u;
const JSON_VALUE = /-?\d[\d.eE+-]*|true|false|null|[[{]/gu;

/**
 * No less than V8 takes to serialize what the JSON `text` holds, as the Worker does to keep an
 * attachment. A string holding any character past Latin-1 takes two bytes for each of its UTF-16
 * code units, so a line with one ✔ in it takes twice what its ASCII would. A number takes at most
 * 9 bytes, an object or array at most 17 besides what it holds.
 */
export const storedBytes = (text: string) => {
  let sum = 3;

  for (const [literal] of text.matchAll(JSON_STRING)) {
    const units = literal.length - 2;
    sum += 6 + (WIDE.test(literal) ? 2 * units : units);
  }

  for (const [token] of text
    .replaceAll(JSON_STRING, " ")
    .matchAll(JSON_VALUE)) {
    sum += token === "{" || token === "[" ? 17 : 9;
  }

  return sum;
};

/**
 * Whether a hub too old to take a longer report can read this report frame and keep it on the
 * spoke's socket, with room left for the name it is kept under and when it came. A hub that reads
 * a longer one keeps the tailnet's devices in its own storage, so a report over this still counts.
 */
export const keepable = (frame: string) =>
  new TextEncoder().encode(frame).length <= MAX_FRAME_BYTES &&
  storedBytes(frame) <= MAX_KEPT_REPORT_BYTES;

/**
 * What the hub sends back on a spoke's socket each time it keeps a report, so the spoke can time
 * the hub. It never reads as a `Down`, so a spoke too old to know it ignores it.
 */
export const Heard = Schema.fromJsonString(
  Schema.Struct({ kind: Schema.Literal("heard") })
);

/** The `Heard` frame, as the hub sends it. */
export const HEARD = Schema.encodeSync(Heard)({ kind: "heard" });
