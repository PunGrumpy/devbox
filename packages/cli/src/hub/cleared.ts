import type { Storage } from "@devbox/machine/storage.ts";

import type { RecordBook } from "./record.ts";

type Cleared = NonNullable<Storage["last"]>;

const DONE = 200;

const KIND = /^[a-z][a-z0-9-]{0,31}$/u;
const MOST_KINDS = 20;

const inTheRecord = ({ back, stayedCount, went }: Cleared) => ({
  back: String(back),
  stayed: String(stayedCount),
  went: went
    .filter(({ count, kind }) => count > 0 && KIND.test(kind))
    .slice(0, MOST_KINDS)
    .map(({ count, kind }) => `${kind}:${count}`)
    .join(","),
});

/**
 * Writes in the record how each clear a machine took has ended, once that machine says so: how many
 * of each kind went, how much came back and how many stayed. What a machine says of them by name
 * stays out, and so does a kind that does not read as one.
 */
export const writeCleared = (
  book: Pick<RecordBook, "clearing" | "end">,
  storageOf: (machine: string) => Storage | undefined,
  now: number
) => {
  for (const { id, machine, run } of book.clearing(now)) {
    const last = storageOf(machine)?.last;

    if (last?.run === run) {
      book.end(id, DONE, inTheRecord(last));
    }
  }
};
