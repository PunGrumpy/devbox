import { z } from "zod";

import type { FetchLike } from "@/lib/auth";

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

/** What the page reads of a reply to an op: the hub's sentence when it refused, and a journal when one came. */
export type Reply = z.infer<typeof replySchema>;

/** Reads a reply's body as JSON into what {@link refusalOf} and the ops read, or nothing when it is not. */
export const replyOf = (body: string) => {
  try {
    const json: unknown = JSON.parse(body);
    const journal = journalSchema.safeParse(json);
    const reply = replySchema.parse(json);

    return journal.success ? { ...reply, journal: journal.data } : reply;
  } catch {
    return {} satisfies Reply;
  }
};

/**
 * How a root op on one unit went, as the person reads it: done, with what it brought back, or
 * refused, with why. `signedOut` says the page's own session ended, which no sentence here fixes.
 */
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

const opPath = (name: string, op: string) =>
  `/api/machines/${encodeURIComponent(name)}/${op}`;

const settle = async <Value>(
  asking: ReturnType<FetchLike>,
  took: (status: number, reply: Reply) => Value | null,
  fallback: string
) => {
  try {
    const response = await asking;
    const reply = replyOf(await response.text().catch(() => ""));
    const value = took(response.status, reply);

    return value === null
      ? refusalOf(response.status, reply, fallback)
      : ({ ok: true, value } satisfies OpOutcome<Value>);
  } catch {
    return refused("The hub is not answering.");
  }
};

/** Asks the hub to have devboxd on `name` restart `unit`, and says how it went. */
export const requestRestart = async (
  name: string,
  unit: string,
  request: FetchLike = fetch
) =>
  await settle(
    request(opPath(name, "restart-unit"), {
      body: JSON.stringify({ unit }),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
    }),
    (status) => (status === HTTP_OK ? `${name} restarted ${unit}.` : null),
    `${name} did not restart ${unit}.`
  );

/** Asks the hub for the last `lines` lines of `unit`'s journal on `name`. */
export const requestJournal = async (
  name: string,
  unit: string,
  lines: number,
  request: FetchLike = fetch
) =>
  await settle(
    request(
      `${opPath(name, "journal")}?${new URLSearchParams({ lines: String(lines), unit }).toString()}`,
      { cache: "no-store" }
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
