import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import { jsonIn, replyOf } from "@/lib/ops";
import type { RepoAddress } from "@/lib/repo";
import { gaveUp } from "@/lib/wait";

const saidSchema = z.object({
  branch: z.string(),
  dockerfile: z.boolean(),
  env: z.array(z.string()),
  port: z.number().nullable(),
});

/** What a repo says of how to deploy it: `env` holds the names in its example env file, never a value. */
export type RepoSaid = z.infer<typeof saidSchema>;

/** What came of looking at a repo. One that could not be read stops no deploy. */
export type RepoLook =
  | { readonly kind: "read"; readonly said: RepoSaid }
  | { readonly kind: "signed-out" }
  | {
      readonly kind: "unread";
      /** Set where the hub found no public repo, which a private one looks like. */
      readonly missing: boolean;
      readonly why: string;
    };

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

// WARNING: the hub may take longer than this, and the page then goes on without its answer, since a person who can fill in the rest should not wait for it.
const LOOK_MS = 8000;

/** How long typing must pause before the page asks. */
export const LOOK_PAUSE_MS = 400;

const unread = (why: string, missing = false) =>
  ({ missing, why, kind: "unread" }) satisfies RepoLook;

const FALLBACK = "The hub could not read this repo. Check the rest by hand.";

const NO_SUCH_PATH = "Nothing is here.";

const lookIn = (status: number, body: string, onDefault: boolean) => {
  if (status === HTTP_UNAUTHORIZED) {
    return { kind: "signed-out" } satisfies RepoLook;
  }

  const said = saidSchema.safeParse(jsonIn(body));

  if (said.success) {
    return { kind: "read", said: said.data } satisfies RepoLook;
  }

  const { error = NO_SUCH_PATH } = replyOf(body);

  return error === NO_SUCH_PATH
    ? unread(FALLBACK)
    : unread(error, onDefault && status === HTTP_NOT_FOUND);
};

/** Asks the hub what the public repo at an address says, on its default branch when none is given. */
export const lookAt = async (
  { branch, url }: RepoAddress,
  signal: AbortSignal,
  request: FetchLike = fetch
) => {
  const onDefault = branch === null || branch === "";
  const query = new URLSearchParams(onDefault ? { url } : { branch, url });

  try {
    const response = await request(`/api/repo?${query.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(LOOK_MS)]),
    });

    return lookIn(response.status, await response.text(), onDefault);
  } catch (error) {
    return unread(
      gaveUp(error)
        ? "The repo took too long to read. Check the rest by hand."
        : FALLBACK
    );
  }
};
