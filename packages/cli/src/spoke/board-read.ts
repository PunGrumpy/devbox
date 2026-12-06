import { Schema } from "effect";

/** The most threads, newest first, and open tasks, oldest first, one Board read gives. */
export const BOARD_THREADS = 8;
export const BOARD_TASKS = 8;

/** The most of one message's text a Board read gives, on one line. */
export const BOARD_TEXT_CHARS = 200;

/** The most of a channel's path or an author's handle a Board read gives. */
export const BOARD_NAME_CHARS = 80;

/**
 * The most a Board read takes once it goes up a spoke's socket: as JSON, inside a JSON string,
 * inside a frame the hub on Cloudflare reads only up to 12 KiB. A log read keeps to the same.
 */
export const BOARD_REPLY_BYTES = 9 * 1024;

const Said = Schema.Struct({
  text: Schema.String,
  by: Schema.String,
  at: Schema.String,
});

/** A thread as the page shows it: its root, how many replies it has, and the latest of them. */
export const BoardThread = Schema.Struct({
  channel: Schema.String,
  id: Schema.String,
  text: Schema.String,
  by: Schema.String,
  at: Schema.String,
  replies: Schema.Int,
  last: Schema.NullOr(Said),
});

export type BoardThread = typeof BoardThread.Type;

/** An open task: where it is, what it says, its state, and who holds it, if anyone does. */
export const BoardTask = Schema.Struct({
  channel: Schema.String,
  id: Schema.String,
  text: Schema.String,
  state: Schema.String,
  claimedBy: Schema.NullOr(Schema.String),
});

export type BoardTask = typeof BoardTask.Type;

/**
 * What a spoke answers a `board` read with. `off` is a machine where no board answers: Board is
 * not chosen, not running, or has signed no token here. `unreadable` is a board that answered with
 * something this devbox cannot read, as a newer Board may. `v` is this shape's version.
 */
export const BoardRead = Schema.Union([
  Schema.Struct({ v: Schema.Literal(1), board: Schema.Literal("off") }),
  Schema.Struct({ v: Schema.Literal(1), board: Schema.Literal("unreadable") }),
  Schema.Struct({
    v: Schema.Literal(1),
    board: Schema.Literal("read"),
    threads: Schema.Array(BoardThread),
    tasks: Schema.Array(BoardTask),
  }),
]);

export type BoardRead = typeof BoardRead.Type;
