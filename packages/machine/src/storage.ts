import { Schema } from "effect";

import { NonNegative } from "./vitals.ts";

/** What devbox can clear, by kind. */
export const CLEARED = [
  "worktrees",
  "bun",
  "pnpm",
  "npm",
  "uv",
  "pip",
  "go",
] as const;

export type Cleared = (typeof CLEARED)[number];

/**
 * What stays on a machine, by kind. One of `CLEARED` is here for the part of it that stays, such as a
 * worktree with changes, or a cache whose owner runs.
 */
export const KEPT = [
  ...CLEARED,
  "cache-folders",
  "sessions",
  "browsers",
  "docker",
  "apt",
  "journal",
] as const;

export type Kept = (typeof KEPT)[number];

/** Why something stays. `unsure` stands for each thing that could not be read or asked. */
export const REASONS = [
  "unsure",
  "recent",
  "changed",
  "stashed",
  "own-files",
  "unmerged",
  "unbranched",
  "no-default-branch",
  "in-use",
  "thread-open",
  "locked",
  "mid-merge",
  "submodules",
  "mounted",
  "misplaced",
  "not-yours",
  "replaced",
  "gone",
  "nobody-knows",
  "needed",
  "not-yet",
] as const;

export type Reason = (typeof REASONS)[number];

/** How a finished worktree's work is in the default branch. */
export const MERGED = [
  "no-commits",
  "ancestor",
  "rebased",
  "squashed",
  "same",
] as const;

export type Merged = (typeof MERGED)[number];

/**
 * What a machine could clear, as it last looked. Each kind, reason and state is any string on the
 * wire, for the reason AppStatus gives. No path is in it.
 *
 * `back` is bytes that come back, and never more than the truth. For the whole it is what clearing
 * everything in `goes` gives. For one kind or one line it is what the whole loses without it, so
 * those need not add up: two that share a file give it back only together.
 */
export const Storage = Schema.Struct({
  at: Schema.NullOr(Schema.String),
  /** The name of the list this sums up, or null before the first look. */
  list: Schema.NullOr(Schema.String),
  /** `looking`, `ready` or `clearing`. */
  state: Schema.String,
  back: NonNegative,
  /** Whether the look stopped before it had read everything, so more may come back. */
  partial: Schema.Boolean,
  goes: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      count: NonNegative,
      /** Null where its owner cannot say, and then not in the whole either. */
      back: Schema.NullOr(NonNegative),
    })
  ),
  stays: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      count: NonNegative,
      size: Schema.NullOr(NonNegative),
      /** The most common first. One thing counts once for each of its reasons. */
      reasons: Schema.Array(
        Schema.Struct({ why: Schema.String, count: NonNegative })
      ),
    })
  ),
  last: Schema.NullOr(
    Schema.Struct({
      run: Schema.String,
      at: Schema.String,
      back: NonNegative,
      went: Schema.Array(
        Schema.Struct({
          kind: Schema.String,
          count: NonNegative,
          back: Schema.NullOr(NonNegative),
        })
      ),
      /** At most `NAMED_STAYED`, each name cut to `NAME_LENGTH`. */
      stayed: Schema.Array(
        Schema.Struct({
          kind: Schema.String,
          name: Schema.String,
          why: Schema.String,
        })
      ),
      stayedCount: NonNegative,
    })
  ),
});

export type Storage = typeof Storage.Type;

export const NAMED_STAYED = 5;

export const NAME_LENGTH = 60;

/** One thing that can go. `line` is its number in the list, which a request to clear names. */
export const CleanLine = Schema.Struct({
  line: NonNegative,
  kind: Schema.String,
  name: Schema.String,
  repo: Schema.NullOr(Schema.String),
  merged: Schema.NullOr(Schema.String),
  pull: Schema.NullOr(NonNegative),
  thread: Schema.NullOr(Schema.String),
  back: Schema.NullOr(NonNegative),
});

export type CleanLine = typeof CleanLine.Type;

export const LINES_A_PAGE = 50;

export const MAX_LINES = 800;

/** A page of the list a machine made, by kind in the order of `CLEARED`, the largest first in each. `next` is the line to ask from, or null at the end. */
export const CleanPage = Schema.Struct({
  list: Schema.String,
  at: Schema.String,
  total: NonNegative,
  next: Schema.NullOr(NonNegative),
  lines: Schema.Array(CleanLine),
});

export type CleanPage = typeof CleanPage.Type;

/**
 * What a request of the hub asks. `list` carries `from`, the line to begin at. `clear` carries `list`,
 * the name of the list the person saw, and `lines`, what goes from it: a comma list of kinds, each
 * standing for all of its lines, and of line numbers. It names what goes and never what stays, so a
 * field that is lost on the way clears less and not more.
 */
export const CLEAN_ACTS = ["look", "list", "clear"] as const;

export type CleanAct = (typeof CLEAN_ACTS)[number];

/** The name of a list: 24 random hex characters, new with each look. */
export const ListName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9a-f]{24}$/u))
);
