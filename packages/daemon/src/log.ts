import type { LogRead } from "@devbox/machine/fields.ts";
import { Effect, FileSystem, Option } from "effect";

import {
  endsInKey,
  looksLikeKey,
  opensKey,
  plain,
  redact,
  withoutUnfinished,
} from "./redact.ts";
import type { Redacted } from "./redact.ts";
import { filesOf, runState, runsDir, withoutLinks } from "./runs.ts";
import type { RunState } from "./runs.ts";

/** How much of a run's log one read goes through for lines that fit in it. */
export const LOG_BYTES = 8 * 1024;

/**
 * The most of one line a read goes through. A line longer than this shows as it stood here, and
 * the rest of it is passed over.
 */
export const LINE_BYTES = 1024 * 1024;

/** The most of one line a read gives. */
export const LOG_LINE_CHARS = 500;

/**
 * The most a read's lines take once they go up a spoke's socket: as JSON, inside a JSON string,
 * inside a frame the hub on Cloudflare reads only up to 12 KiB.
 */
export const LOG_REPLY_BYTES = 9 * 1024;

const BLOCK_BYTES = 64 * 1024;

const SHOWN_BYTES = 4 * 1024;

const KEY_BYTES = 16 * 1024;

const MARK_BYTES = 80;

/** Lines of a run's log from one byte to the next, and how the run stands. */
export interface LogChunk extends RunState {
  readonly from: number;
  /** Where the next read starts. */
  readonly next: number;
  /** The lines that ended between `from` and `next`, each whole and once. */
  readonly lines: readonly string[];
  /** The line still being written at `next`, as it stands now, or null when there is none. */
  readonly live: string | null;
  /** Whether the log already holds more past `next`, so a read now gets more. */
  readonly more: boolean;
}

/** What one read takes from a log. */
export type Taken = Pick<LogChunk, "next" | "lines" | "live" | "more">;

/** Reads `length` bytes of a log from byte `position`, or fewer at its end. */
export type BytesAt = (
  position: number,
  length: number
) => Effect.Effect<Uint8Array>;

const NEWLINE = 10;
const RETURN = 13;

const decoder = new TextDecoder();

const indexIn = (block: Uint8Array, byte: number, from: number) => {
  const found = block.indexOf(byte, from);

  return found === -1 ? block.length : found;
};

const withoutLastWord = (text: string) =>
  text.slice(0, Math.max(0, text.search(/[\s"'<>][^\s"'<>]*$/u)));

interface Redraw {
  readonly text: string;
  readonly cut: boolean;
  readonly unfinished: boolean;
  readonly keyAfterCut: boolean | null;
}

const redrawOf = (
  bytes: Uint8Array,
  keyAfterCut: boolean | null,
  unfinished: boolean
) => {
  const text = plain(decoder.decode(bytes));

  return text.trim() === ""
    ? null
    : ({
        cut: bytes.length === SHOWN_BYTES,
        text,
        unfinished,
        keyAfterCut,
      } satisfies Redraw);
};

const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

const keyMarkIn = (text: string) => {
  if (opensKey(text)) {
    return true;
  }

  return text.includes("-----END ") ? false : null;
};

const shownOf = (
  { cut, text, unfinished, keyAfterCut }: Redraw,
  inKey: boolean
) => {
  const redacted = redact(withoutLinks(text), inKey);

  // WARNING: a cut redraw can end in half a secret, which looks like none, so drop its last word before anything shows it.
  const whole = cut ? withoutLastWord(redacted.text) : redacted.text;
  const safe = unfinished ? withoutUnfinished(whole) : whole;

  return {
    text: safe.slice(0, LOG_LINE_CHARS),
    inKey: keyAfterCut ?? redacted.inKey,
  } satisfies Redacted;
};

const replyBytes = (line: string) =>
  Buffer.byteLength(JSON.stringify(JSON.stringify(line))) + 1;

const replyless = (live: string | null) =>
  live === null ? 0 : replyBytes(live);

const lineReader = (from: number, size: number, startsInKey: boolean) => {
  const lines: string[] = [];
  let spent = 0;
  let skipping = from > 0;
  let lineStart = from;
  let inKey = startsInKey;
  let shown: Redraw | null = null;
  let opensBefore = false;
  let redraw: Uint8Array[] = [];
  let kept = 0;
  let passed = "";
  let keyAfterCut: boolean | null = null;

  const stop = (next: number, more: boolean, live: string | null = null) =>
    ({ next, lines, live, more }) satisfies Taken;

  const pass = (bytes: Uint8Array) => {
    const text = passed + latin(bytes);
    passed = text.slice(-MARK_BYTES);

    return keyMarkIn(text);
  };

  const keep = (bytes: Uint8Array) => {
    const piece = bytes.subarray(0, SHOWN_BYTES - kept);
    redraw.push(piece);
    kept += piece.length;

    if (piece.length < bytes.length) {
      passed ||= latin(Buffer.concat(redraw)).slice(-MARK_BYTES);
      keyAfterCut = pass(bytes.subarray(piece.length)) ?? keyAfterCut;
    }
  };

  const endRedraw = (unfinished = false) => {
    const now = redrawOf(Buffer.concat(redraw), keyAfterCut, unfinished);
    redraw = [];
    kept = 0;
    passed = "";
    keyAfterCut = null;

    if (now !== null) {
      opensBefore ||= shown?.keyAfterCut ?? opensKey(shown?.text ?? "");
      shown = now;
    }
  };

  const give = () => {
    if (shown === null) {
      return true;
    }

    const line = shownOf(shown, inKey || opensBefore);
    const cost = replyBytes(line.text);

    if (spent + cost > LOG_REPLY_BYTES) {
      return false;
    }

    lines.push(line.text);
    ({ inKey } = line);
    spent += cost;

    return true;
  };

  const endLine = (next: number) => {
    if (!give()) {
      return stop(lineStart, true);
    }

    shown = null;
    opensBefore = false;
    lineStart = next;

    return next - from >= LOG_BYTES ? stop(next, next < size) : null;
  };

  const skip = (block: Uint8Array, at: number) => {
    const newline = block.indexOf(NEWLINE);
    skipping = newline === -1;
    lineStart = skipping ? at + block.length : at + newline + 1;
    inKey = pass(skipping ? block : block.subarray(0, newline)) ?? inKey;
    passed = skipping ? passed : "";

    return skipping ? lineStart : newline + 1;
  };

  const scan = (block: Uint8Array, at: number, start: number) => {
    let redrawn = start;
    let newline = -1;
    let ret = -1;

    while (redrawn < block.length) {
      newline = newline < redrawn ? indexIn(block, NEWLINE, redrawn) : newline;
      ret = ret < redrawn ? indexIn(block, RETURN, redrawn) : ret;
      const end = Math.min(newline, ret);

      if (end === block.length) {
        break;
      }

      keep(block.subarray(redrawn, end));
      endRedraw();
      redrawn = end + 1;

      const stopped = end === newline ? endLine(at + redrawn) : null;

      if (stopped !== null) {
        return stopped;
      }
    }

    keep(block.subarray(redrawn));

    return null;
  };

  return {
    step: (block: Uint8Array, at: number) => {
      const start = skipping ? skip(block, at) : 0;

      if (skipping) {
        return start - from >= LINE_BYTES ? stop(start, true) : null;
      }

      const stopped = scan(block, at, start);

      if (stopped !== null || at + block.length - lineStart < LINE_BYTES) {
        return stopped;
      }

      if (shown === null) {
        endRedraw(true);
      }

      return give() ? stop(at + block.length, true) : stop(lineStart, true);
    },

    end: (at: number, ended: boolean) => {
      if (skipping) {
        return stop(Math.max(from, at), false);
      }

      if (ended || shown === null) {
        endRedraw(true);
      }

      if (ended) {
        return give() ? stop(at, false) : stop(lineStart, true);
      }

      const live =
        shown === null ? null : shownOf(shown, inKey || opensBefore).text;

      return spent + replyless(live) > LOG_REPLY_BYTES
        ? stop(lineStart, true)
        : stop(lineStart, false, live);
    },
  };
};

const insideKey: (
  bytesAt: BytesAt,
  from: number,
  back?: number
) => Effect.Effect<boolean> = (bytesAt, from, back = KEY_BYTES) =>
  Effect.gen(function* () {
    if (from === 0) {
      return false;
    }

    const start = Math.max(0, from - back);
    const around = yield* bytesAt(start, from - start + SHOWN_BYTES);
    const lineEnd = indexIn(around, NEWLINE, from - 1 - start);
    const before = decoder.decode(around.subarray(0, lineEnd)).split("\n");
    const inKey = endsInKey(before, start > 0);

    if (Option.isSome(inKey) || start === 0) {
      return Option.getOrElse(inKey, () => false);
    }

    return back < LINE_BYTES
      ? yield* insideKey(bytesAt, from, back * 8)
      : looksLikeKey(before);
  });

/**
 * Reads lines from a log of `size` bytes, from byte `from`. A read decodes a redraw only from its
 * first byte: the start of the log, or the byte after a newline or a carriage return. So a one-time
 * link in a redraw is decoded whole, or cut short at its end, and `withoutLinks` hides it either
 * way. A `from` that does not follow a newline is inside a line, and the read passes over the rest
 * of that line, and only looks there for a private key it begins or ends.
 *
 * Each line is given once, when its newline comes, as its last redraw that says something stood,
 * without terminal codes, control characters, secrets or one-time links, and cut to
 * `LOG_LINE_CHARS`. A read that starts after lines a private key could hold looks back for where the
 * key begins, as far as `LINE_BYTES`, and so hides the rest of it. When every line that far back
 * could be part of a key and one is as wide as a key's, it reads as inside one. The line still being
 * written comes back as `live`, without a token it ends in, however short, and the next read starts
 * at its start again. `ended` says nothing more will be written, so the log's last line ends with
 * it.
 *
 * One read goes through `LOG_BYTES` of whole lines and at most `LINE_BYTES` of the line after
 * them, so about a megabyte from disk, a 64 KiB block at a time. It holds one block and 4 KiB of
 * each of two redraws, however long a line is. A line longer than `LINE_BYTES` is given as it
 * stood there, and the next read passes over the rest of it.
 */
export const takeLines = (
  bytesAt: BytesAt,
  size: number,
  from: number,
  ended: boolean
) =>
  Effect.gen(function* () {
    const reader = lineReader(from, size, yield* insideKey(bytesAt, from));
    let at = from > 0 ? from - 1 : 0;

    while (at < size) {
      const block = yield* bytesAt(at, Math.min(BLOCK_BYTES, size - at));

      if (block.length === 0) {
        break;
      }

      const stopped = reader.step(block, at);

      if (stopped !== null) {
        return stopped;
      }

      at += block.length;
    }

    return reader.end(at, ended);
  });

const NOTHING = (from: number) =>
  ({ next: from, lines: [], live: null, more: false }) satisfies Taken;

const takenFrom = (file: string, from: number, ended: boolean) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const handle = yield* fs.open(file);
      const size = Number((yield* handle.stat).size);

      if (from >= size) {
        return NOTHING(from);
      }

      const bytesAt: BytesAt = (position, length) =>
        handle.readAlloc(length, { position: BigInt(position) }).pipe(
          Effect.map(Option.getOrElse(() => new Uint8Array())),
          Effect.orElseSucceed(() => new Uint8Array())
        );

      return yield* takeLines(bytesAt, size, from, ended);
    })
  ).pipe(Effect.orElseSucceed(() => NOTHING(from)));

/**
 * The lines of the run's log from `read.from`, recorded under `<data>`, or none when no run has
 * that id. How the run stands is read before its log, so a run that has ended has written all it
 * will, and the read takes its last line even without a newline.
 */
export const readLog = (data: string, read: LogRead) =>
  Effect.gen(function* () {
    const dir = runsDir(data);
    const state = yield* runState(dir, read.run);

    if (Option.isNone(state)) {
      return Option.none<LogChunk>();
    }

    const taken = yield* takenFrom(
      filesOf(dir, read.run).log,
      read.from,
      state.value.status !== "running"
    );

    return Option.some({
      ...state.value,
      from: read.from,
      ...taken,
    } satisfies LogChunk);
  });
