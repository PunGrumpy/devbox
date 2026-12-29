import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import {
  garbled,
  GARBLED_READ,
  late,
  LATE_READ,
  mayHaveRun,
  noAnswer,
  unreadable,
  WAIT_MS,
} from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_LARGE = 413;
const HTTP_GATEWAY_TIMEOUT = 504;
const SSH_FAILED = 255;

/** The most lines the page keeps of one log. Older lines go first. */
export const MAX_LINES = 5000;

/** How long the page waits between reads while the log has nothing new. */
export const POLL_MS = 1000;

/** How long it waits when the log already holds more than one read took. */
export const MORE_MS = 150;

/** The longest it waits after reads that failed. */
export const MOST_BACKOFF_MS = 10_000;

/** What the page asks the hub to install, and on which of its machines. */
export interface InstallRequest extends Spec {
  readonly installer: string;
  readonly name: string;
  readonly user: string;
  readonly host: string;
  readonly port: number;
  readonly jump: string | null;
}

/** An install that started: where it runs, what it installs, and its run's id there. */
export interface Job {
  readonly installer: string;
  readonly run: string;
  readonly name: string;
  /** `user@host`, as the person typed them. */
  readonly target: string;
}

const chunkSchema = z.object({
  code: z.number().int().nullable(),
  endedAt: z.string().nullable(),
  from: z.number().int().nonnegative(),
  lines: z.array(z.string()),
  live: z.string().nullable(),
  more: z.boolean(),
  next: z.number().int().nonnegative(),
  status: z.string(),
});

/** Lines of a run's log from one byte to the next, and how the run stands, as the hub relays them. */
export type LogChunk = z.infer<typeof chunkSchema>;

/** What the page holds of a log: its lines, where the next read starts, and why the last one failed. */
export interface Log {
  readonly lines: readonly string[];
  /** The line still being written, as it stood at the last read, or null when there is none. */
  readonly live: string | null;
  readonly next: number;
  /** How many lines went from the front to keep `MAX_LINES`. */
  readonly dropped: number;
  /** Why the last read failed, or null when it worked. */
  readonly trouble: string | null;
  /** How many reads in a row failed. */
  readonly misses: number;
  /** Whether the last read left more to read at once. */
  readonly more: boolean;
}

export const EMPTY_LOG: Log = {
  dropped: 0,
  lines: [],
  live: null,
  misses: 0,
  more: false,
  next: 0,
  trouble: null,
};

/**
 * The log with a chunk's lines added, and the line still being written as the chunk found it. A
 * chunk that does not start where the log ends answers an older read, so it changes nothing.
 */
export const appendChunk = (log: Log, chunk: LogChunk) => {
  if (chunk.from !== log.next) {
    return log;
  }

  const all = [...log.lines, ...chunk.lines];
  const over = Math.max(0, all.length - MAX_LINES);

  return {
    dropped: log.dropped + over,
    lines: all.slice(over),
    live: chunk.live,
    misses: 0,
    more: chunk.more,
    next: chunk.next,
    trouble: null,
  } satisfies Log;
};

/** The log after a read that failed, saying why. */
export const missedRead = (log: Log, why: string) =>
  ({ ...log, misses: log.misses + 1, trouble: why }) satisfies Log;

const GIVE_UP_AFTER = 3;

/** Whether so many reads in a row failed that the page cannot say how the run goes. */
export const isUnread = (log: Log) => log.misses >= GIVE_UP_AFTER;

/** How a run stands, by the last chunk read: still going, or ended well or not once all of it is read. */
export const outcomeOf = (chunk: LogChunk) => {
  if (chunk.status === "running" || chunk.more) {
    return "running" as const;
  }

  return chunk.status === "ok" ? ("ok" as const) : ("failed" as const);
};

/** How long to wait before the next read: soon while there is more, longer after each read that failed. */
export const pollDelay = (log: Log) => {
  if (log.misses > 0) {
    return Math.min(POLL_MS * 2 ** log.misses, MOST_BACKOFF_MS);
  }

  return log.more ? MORE_MS : POLL_MS;
};

/** Why an install failed, from how its run ended and the last line it printed. */
export const failureReason = (chunk: LogChunk, log: Log, job: Job) => {
  const last = log.lines.at(-1);
  const said = last === undefined ? "" : ` Its last line: “${last}”`;

  if (chunk.code === null) {
    return `The install stopped without saying how. ${job.installer} may have restarted.${said}`;
  }

  if (chunk.code === SSH_FAILED) {
    return `${job.installer} could not reach ${job.target} over ssh, or could not sign in there without a password.${said}`;
  }

  return `The installer on ${job.target} stopped with exit code ${chunk.code}.${said}`;
};

/** Your machines that can install devbox on another: those whose spoke trusts this hub and answers. */
export const installersOf = (machines: readonly Machine[]) =>
  machines
    .filter(({ spoke, state }) => spoke === "trusted" && state !== "offline")
    .toSorted((a, b) => Number(b.here) - Number(a.here))
    .map(({ name }) => name);

/**
 * Whether a machine by `name` reports to this hub now: its spoke trusts this hub and it is not
 * offline. Names match in any case, as tailnet names do.
 */
export const reports = (machines: readonly Machine[], name: string) =>
  machines.some(
    (machine) =>
      machine.spoke === "trusted" &&
      machine.state !== "offline" &&
      machine.name.toLowerCase() === name.toLowerCase()
  );

/** Whether a log view scrolled to within a line of its end, so new lines should keep it there. */
export const atEnd = (view: {
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly scrollTop: number;
}) => view.scrollHeight - view.scrollTop - view.clientHeight < 24;

type Started =
  | { readonly ok: true; readonly run: string }
  | {
      readonly message: string;
      readonly ok: false;
      readonly signedOut: boolean;
    };

type Read =
  | { readonly chunk: LogChunk; readonly ok: true }
  | {
      readonly denied?: true;
      readonly message: string;
      readonly ok: false;
      readonly signedOut: boolean;
    };

const errorSchema = z.object({ error: z.string() });
const startedSchema = z.object({ run: z.string().min(1) });

const SIGNED_OUT = {
  message: "Your session ended. Sign in again.",
  ok: false,
  signedOut: true,
} as const;

const failed = (message: string) =>
  ({ message, ok: false, signedOut: false }) as const;

const sentenceOf = (
  refusal: z.infer<typeof errorSchema> | undefined,
  fallback: string
) => {
  const text = refusal?.error.trim() ?? "";

  if (text === "") {
    return fallback;
  }

  return /[.!?]$/u.test(text) ? text : `${text}.`;
};

const fallbackOf = (
  status: number,
  installer: string,
  unreadAnswer: string
) => {
  switch (status) {
    case HTTP_NOT_FOUND: {
      return `The hub no longer lists ${installer}.`;
    }

    case HTTP_TOO_LARGE: {
      return "The hub did not read that much.";
    }

    case HTTP_GATEWAY_TIMEOUT: {
      return `${installer} did not answer in time. Try again.`;
    }

    default: {
      return unreadAnswer;
    }
  }
};

const machinePath = (installer: string, last: string) =>
  `/api/machines/${encodeURIComponent(installer)}/${last}`;

/** Asks the hub to have `installer` install devbox on the machine the request names. */
export const requestInstall = async (
  { installer, ...body }: InstallRequest,
  request: FetchLike = askOnce
) => {
  try {
    const response = await request(machinePath(installer, "install"), {
      body: JSON.stringify(body),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.install),
    });

    if (response.status === HTTP_UNAUTHORIZED) {
      return SIGNED_OUT satisfies Started;
    }

    const answer: unknown = await response.json().catch(unreadable);
    const started = startedSchema.safeParse(answer);

    if (response.status === HTTP_ACCEPTED && started.success) {
      return { ok: true, run: started.data.run } satisfies Started;
    }

    return failed(
      sentenceOf(
        errorSchema.safeParse(answer).data,
        fallbackOf(response.status, installer, garbled(mayHaveRun(installer)))
      )
    ) satisfies Started;
  } catch (error) {
    return failed(
      noAnswer(error, late(mayHaveRun(installer)))
    ) satisfies Started;
  }
};

/** Reads the install's log on `job.installer` from byte `from`. */
export const requestLog = async (
  job: Pick<Job, "installer" | "run">,
  from: number,
  request: FetchLike = askOnce
) => {
  const query = new URLSearchParams({ from: String(from), run: job.run });

  try {
    const response = await request(
      `${machinePath(job.installer, "log")}?${query.toString()}`,
      { cache: "no-store", signal: AbortSignal.timeout(WAIT_MS.log) }
    );

    if (response.status === HTTP_UNAUTHORIZED) {
      return SIGNED_OUT satisfies Read;
    }

    const answer: unknown = await response.json().catch(unreadable);
    const chunk = chunkSchema.safeParse(answer);

    if (response.status === HTTP_OK && chunk.success) {
      return { chunk: chunk.data, ok: true } satisfies Read;
    }

    const unread = failed(
      sentenceOf(
        errorSchema.safeParse(answer).data,
        fallbackOf(response.status, job.installer, GARBLED_READ)
      )
    );

    return response.status === HTTP_FORBIDDEN
      ? ({ ...unread, denied: true } satisfies Read)
      : (unread satisfies Read);
  } catch (error) {
    return failed(noAnswer(error, LATE_READ)) satisfies Read;
  }
};
