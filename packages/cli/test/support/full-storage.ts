import {
  CLEARED,
  KEPT,
  MAX_LINES,
  NAMED_STAYED,
  REASONS,
} from "@devbox/machine/storage.ts";
import type { Storage } from "@devbox/machine/storage.ts";

/** More bytes than any disk of today has. */
export const HUGE = 98_765_432_109_876;

/** What is kept that only its own program can size. */
export const NOT_SIZED = new Set(["docker", "apt", "journal"]);

/** The most a machine can say of what it can clear, with `name` for each thing that stayed. */
export const fullStorage = (name: string) =>
  ({
    at: "2026-12-29T09:00:00.000Z",
    back: HUGE,
    goes: CLEARED.map((kind) => ({ kind, back: HUGE, count: MAX_LINES })),
    last: {
      at: "2026-12-29T09:00:00.000Z",
      back: HUGE,
      run: "20261210T100000000Z-abcdef",
      stayed: Array.from({ length: NAMED_STAYED }, () => ({
        name,
        kind: "worktrees",
        why: "no-default-branch",
      })),
      stayedCount: 99_999,
      went: CLEARED.map((kind) => ({ kind, back: HUGE, count: MAX_LINES })),
    },
    list: "0123456789abcdef01234567",
    partial: true,
    state: "clearing",
    stays: KEPT.map((kind, i) => ({
      kind,
      count: 99_999,
      reasons: REASONS.map((why) => ({ why, count: 99_999 })),
      size: NOT_SIZED.has(kind) ? null : HUGE - i,
    })),
  }) satisfies Storage;
