import {
  HALF_GAP_MS,
  REPORT_GAP_MS,
  STALE_MS,
} from "@devbox/daemon/agent-socket.ts";
import {
  AGENT_PROTOCOL,
  MAX_AGENT_LINE_BYTES,
} from "@devbox/machine/workspace.ts";
import { Option, Schema } from "effect";

const NEWLINE = 10;

const Given = Schema.Struct({
  id: Schema.String,
  status: Schema.Number,
  body: Schema.String,
});

/** An answer a connection gave to a request devboxd forwarded to it. */
export type Given = typeof Given.Type;

const Half = Schema.Struct({
  kind: Schema.Literal("workspace"),
  workspace: Schema.Record(Schema.String, Schema.Unknown),
});

const Line = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal("hello"), protocol: Schema.Number }),
    Half,
    Given,
  ])
);

const lineOf = (bytes: Buffer) => {
  const text = bytes.toString();

  return Buffer.from(text).equals(bytes)
    ? Schema.decodeUnknownOption(Line)(text)
    : Option.none();
};

/** What devboxd has heard on one connection, and what it owes it, by the rules its docs name. */
export interface Heard {
  held: Buffer;
  greeted: boolean;
  /** Which rule the agent broke first, or null while it broke none. */
  broke: string | null;
  halfAt: number | null;
  readonly asked: Set<string>;
}

/** What the workspace's halves say, since devboxd started. */
export interface Halves {
  /** Each frame the hub may get, in the order devboxd took them. */
  readonly frames: string[];
  at: number | null;
  tooLong: boolean;
}

export const newHeard = () => {
  const heard: Heard = {
    held: Buffer.alloc(0),
    greeted: false,
    broke: null,
    halfAt: null,
    asked: new Set(),
  };

  return heard;
};

export const newHalves = () => {
  const halves: Halves = { frames: [], at: null, tooLong: false };

  return halves;
};

/** Reads `bytes` as devboxd says it does at the steady moment `at`, and gives the answers in them. */
export const hear = (
  heard: Heard,
  halves: Halves,
  bytes: Buffer,
  at: number
) => {
  const given: Given[] = [];

  const halfCame = ({ workspace }: typeof Half.Type) => {
    if (heard.halfAt !== null && at - heard.halfAt < HALF_GAP_MS) {
      heard.broke = "a half too soon";

      return;
    }

    heard.halfAt = at;
    const frame = JSON.stringify({ kind: "workspace", workspace });
    halves.tooLong = Buffer.byteLength(frame) > MAX_AGENT_LINE_BYTES;

    if (!halves.tooLong) {
      halves.frames.push(frame);
      halves.at = at;
    }
  };

  const helloCame = (protocol: number) => {
    if (heard.greeted) {
      heard.broke = "a second hello";
    } else if (protocol === AGENT_PROTOCOL) {
      heard.greeted = true;
      halves.tooLong = false;
    } else {
      heard.broke = "another protocol";
    }
  };

  const read = (line: Buffer) => {
    const said = lineOf(line);

    if (Option.isNone(said)) {
      heard.broke = "an unreadable line";
    } else if ("protocol" in said.value) {
      helloCame(said.value.protocol);
    } else if (!heard.greeted) {
      heard.broke = "no hello";
    } else if ("workspace" in said.value) {
      halfCame(said.value);
    } else if (heard.asked.delete(said.value.id)) {
      given.push(said.value);
    } else {
      heard.broke = "an answer to nothing";
    }
  };

  heard.held = Buffer.concat([heard.held, bytes]);

  while (heard.broke === null) {
    const end = heard.held.indexOf(NEWLINE);
    const length = end === -1 ? heard.held.length : end;

    if (length > MAX_AGENT_LINE_BYTES) {
      heard.broke = "a line too long";
    } else if (end === -1) {
      break;
    } else {
      const line = heard.held.subarray(0, end);
      heard.held = heard.held.subarray(end + 1);
      read(line);
    }
  }

  return given;
};

/** The longest devboxd takes to tell a hub that is there that the workspace came or went. */
export const TOLD_WITHIN_MS = 2 * REPORT_GAP_MS;

/** Whether the half of an agent that is there is one devboxd calls fresh at `at`. */
export const isFresh = ({ at: halfAt, tooLong }: Halves, at: number) =>
  !tooLong && halfAt !== null && at - halfAt <= STALE_MS;
