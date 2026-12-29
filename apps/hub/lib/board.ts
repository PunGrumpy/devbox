import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { leastFor, may, roleSentence } from "@/lib/roles";
import {
  GARBLED_READ,
  LATE_READ,
  noAnswer,
  unreadable,
  WAIT_MS,
} from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;

/** How often the page reads a machine's Board while its section shows. */
export const BOARD_POLL_MS = 10_000;

const saidSchema = z.object({
  at: z.string(),
  by: z.string(),
  text: z.string(),
});

const threadSchema = z.object({
  at: z.string(),
  by: z.string(),
  channel: z.string(),
  id: z.string(),
  last: saidSchema.nullable(),
  replies: z.number().int().nonnegative(),
  text: z.string(),
});

const taskSchema = z.object({
  channel: z.string(),
  claimedBy: z.string().nullable(),
  id: z.string(),
  state: z.string(),
  text: z.string(),
});

const readSchema = z.discriminatedUnion("board", [
  z.object({ board: z.literal("off"), v: z.literal(1) }),
  z.object({ board: z.literal("unreadable"), v: z.literal(1) }),
  z.object({
    board: z.literal("read"),
    tasks: z.array(taskSchema),
    threads: z.array(threadSchema),
    v: z.literal(1),
  }),
]);

/** What a machine's spoke read from its Board, as the hub relays it. */
export type BoardRead = z.infer<typeof readSchema>;

export type BoardThread = z.infer<typeof threadSchema>;

export type BoardTask = z.infer<typeof taskSchema>;

export type BoardAnswer =
  | { readonly ok: true; readonly read: BoardRead }
  | {
      readonly message: string;
      readonly ok: false;
      readonly signedOut: boolean;
    };

const errorSchema = z.object({ error: z.string().min(1) });

const failed = (message: string) =>
  ({ message, ok: false, signedOut: false }) satisfies BoardAnswer;

/** Whether a machine says it runs no Board. */
export const lacksBoard = ({ chosen }: Pick<Machine, "chosen">) =>
  chosen !== null && !chosen.apps.includes("board");

/**
 * Why the page does not ask a machine for its Board, in one sentence, or null when it asks. A
 * machine that reports no choice, from an older devbox, is asked, and the hub's answer says the rest.
 */
export const boardSilence = (machine: Machine) => {
  const { name, role, spoke, state } = machine;

  if (role !== undefined && !may(role, "board")) {
    return roleSentence("Reading a Board", leastFor("board"), role);
  }

  if (state === "offline") {
    return `${name} is offline, so its Board cannot be read.`;
  }

  if (spoke === "untrusted") {
    return `${name} does not trust this hub's key, so its Board cannot be read.`;
  }

  if (spoke === null) {
    return `The hub has heard from no daemon on ${name}, so its Board cannot be read.`;
  }

  if (lacksBoard(machine)) {
    return `${name} does not run Board, where its agents leave each other tasks.${may(role, "copy") ? "" : " An owner can install it."}`;
  }

  return null;
};

/** One sentence for a Board that answered nothing to show, or null when it did. */
export const boardSentence = (name: string, read: BoardRead) => {
  switch (read.board) {
    case "off": {
      return `No Board answers on ${name}. It may still be starting, or devbox up could not start it.`;
    }

    case "unreadable": {
      return `The Board on ${name} answered in a form this devbox cannot read, as a newer Board version may. Update ${name} and the hub.`;
    }

    case "read": {
      return read.threads.length === 0 && read.tasks.length === 0
        ? `Nothing on ${name}'s Board yet.`
        : null;
    }

    default: {
      return read satisfies never;
    }
  }
};

/** The threads by channel, each channel where its newest thread is, newest first. */
export const byChannel = (threads: readonly BoardThread[]) => {
  const channels = new Map<string, BoardThread[]>();

  for (const thread of threads) {
    const kept = channels.get(thread.channel) ?? [];
    kept.push(thread);
    channels.set(thread.channel, kept);
  }

  return [...channels].map(([channel, held]) => ({ channel, threads: held }));
};

/** When a message was posted, such as `5m ago`, or nothing for a time the page cannot read. */
export const postedAgo = (iso: string, now: number) =>
  Number.isNaN(Date.parse(iso)) ? "" : ago(iso, now);

/** Who holds a task, as a phrase: `claimed by ada/claude`, or `not claimed`. */
export const claimOf = ({ claimedBy }: BoardTask) =>
  claimedBy === null ? "not claimed" : `claimed by ${claimedBy}`;

/** Reads what `name`'s Board shows, through the hub. */
export const requestBoard = async (
  name: string,
  request: FetchLike = fetch
) => {
  try {
    const response = await request(
      `/api/machines/${encodeURIComponent(name)}/board`,
      { cache: "no-store", signal: AbortSignal.timeout(WAIT_MS.board) }
    );

    if (response.status === HTTP_UNAUTHORIZED) {
      return {
        message: "Your session ended. Sign in again.",
        ok: false,
        signedOut: true,
      } satisfies BoardAnswer;
    }

    const answer: unknown = await response.json().catch(unreadable);
    const read = readSchema.safeParse(answer);

    if (response.status === HTTP_OK && read.success) {
      return { ok: true, read: read.data } satisfies BoardAnswer;
    }

    const refused = errorSchema.safeParse(answer);

    return failed(refused.success ? refused.data.error : GARBLED_READ);
  } catch (error) {
    return failed(noAnswer(error, LATE_READ));
  }
};
