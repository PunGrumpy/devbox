import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { late, noAnswer, unreadable, WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_UNAUTHORIZED = 401;

const SENTENCE_END = /[.!?]$/u;

const journalSchema = z.object({
  cut: z.boolean(),
  lines: z.array(z.string()),
  unit: z.string(),
});

const replySchema = z
  .object({
    error: z.string().optional().catch(undefined),
    journal: journalSchema.optional().catch(undefined),
  })
  .catch({});

/** A journal as the hub passed it on from a machine's devboxd. */
export type Journal = z.infer<typeof journalSchema>;

type Reply = z.infer<typeof replySchema>;

/** What a reply's body holds as JSON, or null when it is not JSON. */
export const jsonIn = (body: string) => {
  try {
    const json: unknown = JSON.parse(body);

    return json;
  } catch {
    return null;
  }
};

/** Reads a reply's body as JSON into what {@link refusalOf} and the ops read, or nothing when it is not. */
export const replyOf = (body: string) => {
  const json = jsonIn(body);
  const journal = journalSchema.safeParse(json);
  const reply = replySchema.parse(json);

  return (
    journal.success ? { ...reply, journal: journal.data } : reply
  ) satisfies Reply;
};

/** What came of something the hub was asked to do. */
export type OpOutcome<Value> =
  | { readonly ok: true; readonly value: Value }
  | {
      readonly message: string;
      readonly ok: false;
      readonly signedOut: boolean;
    };

const refused = (message: string, signedOut = false) =>
  ({ message, signedOut, ok: false }) as const;

const sentence = (text: string) => {
  const trimmed = text.trim();

  return SENTENCE_END.test(trimmed) ? trimmed : `${trimmed}.`;
};

/**
 * What the page says of a reply that is not what it asked for. The hub words every refusal a
 * machine gives, and its own, in `error`, so the person reads that. A reply with none says
 * `fallback`, and a 401 means the page's session ended.
 */
export const refusalOf = (status: number, reply: Reply, fallback: string) => {
  if (status === HTTP_UNAUTHORIZED) {
    return refused("Your session ended. Sign in again.", true);
  }

  const error = reply.error?.trim() ?? "";

  return refused(error === "" ? fallback : sentence(error));
};

/** Where the hub takes `op` for the machine `name`. */
export const opPath = (name: string, op: string) =>
  `/api/machines/${encodeURIComponent(name)}/${op}`;

/**
 * What came of asking a machine for something: what `took` reads in the reply, or a sentence that
 * says why not, which is `fallback` when the hub gives none.
 */
export const settle = async <Value>(
  asking: ReturnType<FetchLike>,
  took: (status: number, reply: Reply, body: string) => Value | null,
  fallback: string,
  mayHave?: string
) => {
  try {
    const response = await asking;

    const body = (await response.text().catch(unreadable)) ?? "";
    const reply = replyOf(body);
    const value = took(response.status, reply, body);

    return value === null
      ? refusalOf(response.status, reply, fallback)
      : ({ ok: true, value } satisfies OpOutcome<Value>);
  } catch (error) {
    return refused(noAnswer(error, late(mayHave)));
  }
};

/** Asks the hub to have devboxd on `name` restart `unit`, and says how it went. */
export const requestRestart = async (
  name: string,
  unit: string,
  request: FetchLike = askOnce
) =>
  await settle(
    request(opPath(name, "restart-unit"), {
      body: JSON.stringify({ unit }),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS["restart-unit"]),
    }),
    (status) => (status === HTTP_OK ? `${name} restarted ${unit}.` : null),
    `${name} did not restart ${unit}.`,
    `${name} may have restarted the unit. Read its journal before you try again.`
  );

/** Asks the hub for the last `lines` lines of `unit`'s journal on `name`. */
export const requestJournal = async (
  name: string,
  unit: string,
  lines: number,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      `${opPath(name, "journal")}?${new URLSearchParams({ lines: String(lines), unit }).toString()}`,
      { cache: "no-store", signal: AbortSignal.timeout(WAIT_MS.journal) }
    ),
    (status, { journal }) =>
      status === HTTP_OK && journal !== undefined ? journal : null,
    `${name} gave no journal for ${unit}.`
  );

/**
 * What the page says under a journal: how many lines came, and when the machine cut the answer to
 * fit one socket frame, that it holds fewer than were asked for.
 */
export const journalNote = ({ cut, lines }: Journal, asked: number) => {
  const count = `${lines.length} ${lines.length === 1 ? "line" : "lines"}`;

  return cut
    ? `${count} of the ${asked} asked for. The machine cut the rest to fit one answer, so the oldest are left out.`
    : `${count}, newest last.`;
};
