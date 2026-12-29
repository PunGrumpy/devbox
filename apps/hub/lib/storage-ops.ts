import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { jsonIn, opPath, settle } from "@/lib/ops";
import type { Line } from "@/lib/storage";
import { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_PRECONDITION_FAILED = 412;

const startedSchema = z.object({ run: z.string().min(1) });

const lookedSchema = z.object({ looked: z.string() });

const pageSchema = z.object({
  lines: z.array(
    z.object({
      back: z.number().nonnegative().nullable(),
      kind: z.string(),
      line: z.number().int().nonnegative(),
      merged: z.string().nullable(),
      name: z.string(),
      pull: z.number().nullable(),
      repo: z.string().nullable(),
      thread: z.string().nullable(),
    })
  ),
  list: z.string(),
  next: z.number().int().positive().nullable(),
});

/** Some lines of the list a machine made, and the line to ask from next, or null at its end. */
export interface ListPage {
  readonly lines: readonly Line[];
  readonly list: string;
  readonly next: number | null;
}

/** What goes: a kind, for all of it, or a line by its number. */
export type Named = number | string;

interface Clearing {
  readonly lines: readonly Named[];
  readonly list: string;
}

type Asked =
  | { readonly act: "look" }
  | { readonly act: "list"; readonly from: number }
  | ({ readonly act: "clear" } & Clearing);

const post = async (machine: string, body: Asked, request: FetchLike) =>
  await request(opPath(machine, "clean"), {
    body: JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    method: "POST",
    signal: AbortSignal.timeout(WAIT_MS.clean),
  });

/**
 * Has a machine look at what it can clear. The answer is null once it looks, or when it last did,
 * from one that looked too short a time ago to look again.
 */
export const requestLook = async (
  machine: string,
  request: FetchLike = askOnce
) =>
  await settle(
    post(machine, { act: "look" }, request),
    (status, _, body) => {
      if (status === HTTP_ACCEPTED) {
        return { looked: null };
      }

      return status === HTTP_OK
        ? (lookedSchema.safeParse(jsonIn(body)).data ?? null)
        : null;
    },
    `${machine} did not look.`
  );

/** Reads the machine's newest list from line `from` on. */
export const requestList = async (
  machine: string,
  from: number,
  request: FetchLike = askOnce
) =>
  await settle(
    post(machine, { act: "list", from }, request),
    (status, _, body) =>
      status === HTTP_OK
        ? ((pageSchema.safeParse(jsonIn(body)).data ??
            null) satisfies ListPage | null)
        : null,
    `${machine} did not give its list.`
  );

/**
 * Has a machine clear what `lines` names of its list `list`. The answer is the id of the run that
 * does, or what the hub says when the machine has made another list since, which clears nothing.
 */
export const requestClear = async (
  machine: string,
  { lines, list }: Clearing,
  request: FetchLike = askOnce
) =>
  await settle(
    post(machine, { act: "clear", lines, list }, request),
    (status, { error }, body) => {
      if (status === HTTP_PRECONDITION_FAILED && error !== undefined) {
        return { isOld: true, message: error } as const;
      }

      const run =
        status === HTTP_ACCEPTED
          ? startedSchema.safeParse(jsonIn(body)).data?.run
          : undefined;

      return run === undefined ? null : ({ isOld: false, run } as const);
    },
    `${machine} did not start to clear.`,
    `${machine} may have started to clear. Storage shows within a minute whether it did.`
  );
