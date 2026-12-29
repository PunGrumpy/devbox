import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { jsonIn, settle } from "@/lib/ops";
import { WAIT_MS } from "@/lib/wait";

import { sha256 } from "../../../packages/machine/src/dotfiles";
import type { DotFile, DotSet } from "../../../packages/machine/src/dotfiles";

const PATH = "/api/dotfiles";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_CONFLICT = 409;
const HTTP_NOT_FIT = 422;

/** The id of the set that comes with devbox, which every hub has and nobody changes. */
export const DEVBOX_ID = "devbox";

const countSchema = z.number().int().nonnegative();

const versionSchema = z.object({
  at: z.string().nullable(),
  by: z.string().nullable(),
  bytes: countSchema,
  files: countSchema,
  hash: z.string(),
  n: countSchema,
  what: z.string(),
});

/** What the hub tells everybody of a version: who saved it, when, and how much it holds. */
export type VersionRow = z.infer<typeof versionSchema>;

const setSchema = z.object({
  id: z.string(),
  kind: z.enum(["devbox", "own"]),
  name: z.string(),
  versions: z.tuple([versionSchema], versionSchema),
});

/** A set as everybody may see it, with its versions from the newest down. */
export type SetRow = z.infer<typeof setSchema>;

const shelfSchema = z.object({
  canSave: z.boolean(),
  machines: z.array(
    z.object({
      at: z.string(),
      given: z.string().optional(),
      hash: z.string(),
      name: z.string(),
      set: z.string(),
    })
  ),
  sets: z.array(setSchema),
});

/**
 * Every set the hub keeps, and which machine has a version of which. `hash` is the version's, and
 * `given` what the machine says it has, since the lists it got with the files are in that one.
 */
export type Shelf = z.infer<typeof shelfSchema>;

const wordsSchema = z.array(z.string());

const wholeSchema = z.object({
  agents: wordsSchema,
  files: z.array(
    z.object({ path: z.string(), runs: z.boolean(), text: z.string() })
  ),
  id: z.string(),
  n: countSchema,
  name: z.string(),
  skills: wordsSchema,
  tools: wordsSchema,
});

/** A version with what each of its files says, which only an owner reads. */
export type Whole = z.infer<typeof wholeSchema>;

const savedSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: versionSchema,
});

const lineSchema = z.number().int().positive();

const newerSchema = z.object({ error: z.string(), newest: versionSchema });

const troublesSchema = z.object({
  troubles: z
    .array(
      z.object({
        line: lineSchema.nullable(),
        path: z.string().nullable(),
        why: z.string(),
      })
    )
    .min(1),
});

const secretsSchema = z.object({
  secrets: z
    .array(z.object({ kind: z.string(), line: lineSchema, path: z.string() }))
    .min(1),
});

const codeSchema = z.object({
  code: z.string().regex(/^[\w-]{8,128}$/u),
  expiresAt: z.iso.datetime(),
  n: countSchema,
});

/** A code that puts one version on one machine, once. */
export type Code = z.infer<typeof codeSchema>;

const reading = () =>
  ({
    cache: "no-store",
    signal: AbortSignal.timeout(WAIT_MS.dotfiles),
  }) satisfies RequestInit;

const asking = (
  method: "DELETE" | "POST" | "PUT",
  body: string | null,
  wait: number = WAIT_MS.dotfiles
) =>
  ({
    body,
    method,
    cache: "no-store",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(wait),
  }) satisfies RequestInit;

const setPath = (id: string) => `${PATH}/${encodeURIComponent(id)}`;

export const requestShelf = async (request: FetchLike = askOnce) =>
  await settle(
    request(PATH, reading()),
    (status, _, body) => {
      const shelf = shelfSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && shelf.success ? shelf.data : null;
    },
    "The hub did not say which dotfiles it keeps."
  );

export const requestVersion = async (
  id: string,
  n: number,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${setPath(id)}/${n}`, reading()),
    (status, _, body) => {
      const whole = wholeSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && whole.success ? whole.data : null;
    },
    `The hub did not give version ${n}.`
  );

/** A save, and what it starts from. */
export interface Saving {
  /** The set and the version it started from, 0 for its first, or null for a set the hub does not have yet. */
  readonly from: { readonly id: string; readonly n: number } | null;
  /** The files of the version it started from, which the hub has already. */
  readonly had: readonly DotFile[];
  /** The name it gets, or null where it keeps the one it has. */
  readonly name: string | null;
  /** The lines a person said are no secret. */
  readonly notSecret: readonly {
    readonly line: number;
    readonly path: string;
  }[];
  readonly set: DotSet;
  readonly what: string;
}

/** What came of a save that the hub answered: kept, or not and why. */
export type Saved =
  | {
      readonly error: string;
      readonly kind: "newer";
      readonly newest: VersionRow;
    }
  | ({ readonly kind: "saved" } & z.infer<typeof savedSchema>)
  | ({ readonly kind: "secrets" } & z.infer<typeof secretsSchema>)
  | ({ readonly kind: "troubles" } & z.infer<typeof troublesSchema>);

const savedIn = (status: number, body: string) => {
  const json = jsonIn(body);

  if (status === HTTP_CONFLICT) {
    const newer = newerSchema.safeParse(json);

    return newer.success
      ? ({ kind: "newer", ...newer.data } satisfies Saved)
      : null;
  }

  if (status === HTTP_NOT_FIT) {
    const troubles = troublesSchema.safeParse(json);
    const secrets = secretsSchema.safeParse(json);

    if (troubles.success) {
      return { kind: "troubles", ...troubles.data } satisfies Saved;
    }

    return secrets.success
      ? ({ kind: "secrets", ...secrets.data } satisfies Saved)
      : null;
  }

  const saved = savedSchema.safeParse(json);

  return (status === HTTP_OK || status === HTTP_CREATED) && saved.success
    ? ({ kind: "saved", ...saved.data } satisfies Saved)
    : null;
};

const canHash = () => globalThis.crypto.subtle !== undefined;

const filesOf = async (
  { files }: DotSet,
  had: readonly DotFile[],
  isShort: boolean
) => {
  const texts = new Set(isShort ? had.map(({ text }) => text) : []);

  return await Promise.all(
    files.map(async ({ path, runs, text }) =>
      texts.has(text)
        ? { path, runs, sha256: await sha256(text) }
        : { path, runs, text }
    )
  );
};

const save = async (
  { from, had, name, notSecret, set, what }: Saving,
  isShort: boolean,
  request: FetchLike
) => {
  const body = JSON.stringify({
    what,
    agents: set.agents,
    files: await filesOf(set, had, isShort),
    skills: set.skills,
    tools: set.tools,
    from: from?.n,
    name: name ?? undefined,
    notSecret: notSecret.length === 0 ? undefined : notSecret,
  });

  const init = asking(
    from === null ? "POST" : "PUT",
    body,
    WAIT_MS["save-dotfiles"]
  );

  let status = 0;

  const outcome = await settle(
    request(from === null ? PATH : setPath(from.id), init),
    (answered, _, said) => {
      status = answered;

      return savedIn(answered, said);
    },
    "Nothing was saved.",
    "it may have saved. The versions show whether it did."
  );

  return { outcome, status };
};

/**
 * Saves a set, with a file the hub has already named by its hash where the browser can make one,
 * which it does over https and on this machine alone. A hub that no longer has such a file is sent
 * all of them once more.
 */
export const requestSave = async (
  saving: Saving,
  request: FetchLike = askOnce
) => {
  const isShort = canHash() && saving.had.length > 0;
  const { outcome, status } = await save(saving, isShort, request);

  if (isShort && !outcome.ok && status === HTTP_CONFLICT) {
    const again = await save(saving, false, request);

    return again.outcome;
  }

  return outcome;
};

export const requestRemove = async (
  { id, name }: Pick<SetRow, "id" | "name">,
  request: FetchLike = askOnce
) =>
  await settle(
    request(setPath(id), asking("DELETE", null)),
    (status) => (status === HTTP_OK ? id : null),
    `The hub still has ${name}.`,
    "it may have removed them. The list shows whether it did."
  );

export const requestCode = async (
  id: string,
  n: number,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${setPath(id)}/${n}/code`, asking("POST", null)),
    (status, _, body) => {
      const code = codeSchema.safeParse(jsonIn(body));

      return status === HTTP_CREATED && code.success ? code.data : null;
    },
    "The hub made no code."
  );
