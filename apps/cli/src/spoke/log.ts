import { stripVTControlCharacters } from "node:util";

import { Effect, FileSystem, Option } from "effect";

import type { LogRead } from "./fields.ts";
import { filesOf, runState, runsDir, withoutLinks } from "./runs.ts";
import type { RunState } from "./runs.ts";

/** The most of a run's log one read takes. */
export const LOG_BYTES = 8 * 1024;

/** The most of one line a read gives. */
export const LOG_LINE_CHARS = 500;

/**
 * The most a read's lines take once they go up a spoke's socket: as JSON, inside a JSON string,
 * inside a frame the hub on Cloudflare reads only up to 12 KiB.
 */
export const LOG_REPLY_BYTES = 9 * 1024;

/** Lines of a run's log from one byte to the next, and how the run stands. */
export interface LogChunk extends RunState {
  readonly from: number;
  /** Where the next read starts. */
  readonly next: number;
  readonly lines: readonly string[];
  /** Whether the log already holds whole lines past `next`, so a read now gets more. */
  readonly more: boolean;
}

const NEWLINE = 10;

/**
 * One line as a person reads it: without terminal codes, only what a progress bar left last, no
 * other control character, no one-time link, and cut to its first `LOG_LINE_CHARS`.
 */
export const shownLine = (raw: string) => {
  const last =
    stripVTControlCharacters(raw)
      .split("\r")
      .findLast((part) => part !== "") ?? "";

  return withoutLinks(last.replaceAll(/[^\P{Cc}\t]/gu, "")).slice(
    0,
    LOG_LINE_CHARS
  );
};

const replyBytes = (line: string) =>
  Buffer.byteLength(JSON.stringify(JSON.stringify(line))) + 1;

/**
 * The lines in `bytes`, read from a log, and how many bytes they took. Only whole lines are taken,
 * unless `complete` says nothing more will be written, or one line fills the read. Taking stops
 * before the lines would pass `LOG_REPLY_BYTES`, which leaves `budgeted` true. Blank lines are
 * skipped, as `tailOf` skips them.
 */
export const takeLines = (bytes: Uint8Array, complete: boolean) => {
  const end = bytes.lastIndexOf(NEWLINE);

  const whole = (() => {
    if (complete) {
      return bytes.length;
    }

    if (end !== -1) {
      return end + 1;
    }

    return bytes.length >= LOG_BYTES ? bytes.length : 0;
  })();

  const decoder = new TextDecoder();
  const lines: string[] = [];
  let taken = 0;
  let spent = 0;

  while (taken < whole) {
    const stop = bytes.indexOf(NEWLINE, taken);
    const after = stop === -1 || stop >= whole ? whole : stop + 1;

    const line = shownLine(
      decoder.decode(bytes.subarray(taken, stop === -1 ? after : stop))
    );

    const cost = line.trim() === "" ? 0 : replyBytes(line);

    if (spent + cost > LOG_REPLY_BYTES) {
      return { lines, taken, budgeted: true };
    }

    if (cost > 0) {
      lines.push(line);
    }

    spent += cost;
    taken = after;
  }

  return { lines, taken, budgeted: false };
};

const EMPTY = { bytes: new Uint8Array(), size: 0 };

const bytesFrom = (file: string, from: number) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const handle = yield* fs.open(file);
      const size = Number((yield* handle.stat).size);

      if (from >= size) {
        return { bytes: new Uint8Array(), size };
      }

      const read = yield* handle.readAlloc(Math.min(LOG_BYTES, size - from), {
        position: BigInt(from),
      });

      return {
        bytes: Option.getOrElse(read, () => new Uint8Array()),
        size,
      };
    })
  ).pipe(Effect.orElseSucceed(() => EMPTY));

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

    const { bytes, size } = yield* bytesFrom(
      filesOf(dir, read.run).log,
      read.from
    );

    const atEnd = read.from + bytes.length >= size;
    const ended = state.value.status !== "running";
    const { lines, taken, budgeted } = takeLines(bytes, ended && atEnd);
    const next = read.from + taken;

    return Option.some({
      ...state.value,
      from: read.from,
      next,
      lines,
      more: budgeted || (bytes.length >= LOG_BYTES && next < size),
    } satisfies LogChunk);
  });
