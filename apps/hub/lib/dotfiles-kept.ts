import { z } from "zod";

import { isEdited, NO_EDITS } from "@/lib/dotfiles-draft";
import type { Edits } from "@/lib/dotfiles-draft";
import { draftPlace, onForget } from "@/lib/dotfiles-forget";

import { secretsIn } from "../../../packages/machine/src/dotfiles";

/** What a person changed of a set and did not save, and the version they started from. */
export interface Draft {
  readonly edits: Edits;
  /** Null for a set the hub does not have yet, and 0 for the first files of a setup it has. */
  readonly from: number | null;
}

/** The id a set has here before the hub has given it one. */
export const NEW_SET = "new";

/** Whether what starts from `from` is the first version there is. */
export const isFirstVersion = (from: number | null) =>
  from === null || from === 0;

const listSchema = z.array(z.string()).nullable();

const draftSchema = z.object({
  agents: listSchema,
  files: z.array(
    z.tuple([
      z.string(),
      z.object({ runs: z.boolean(), text: z.string() }).nullable(),
    ])
  ),
  fine: z.array(z.tuple([z.string(), z.array(z.string())])),
  from: z.number().int().nonnegative().nullable(),
  name: z.string().nullable(),
  skills: listSchema,
  tools: listSchema,
  what: z.string().nullable(),
});

const keptSchema = z
  .string()
  .transform((text, context) => {
    try {
      const json: unknown = JSON.parse(text);

      return json;
    } catch {
      context.addIssue("not JSON");

      return z.NEVER;
    }
  })
  .pipe(draftSchema);

const draftIn = (text: string | null) => {
  const kept = keptSchema.safeParse(text);

  if (!kept.success) {
    return null;
  }

  const { files, fine, from, ...edits } = kept.data;

  return {
    from,
    edits: { ...edits, files: new Map(files), fine: new Map(fine) },
  } satisfies Draft;
};

type FileEdit =
  Edits["files"] extends ReadonlyMap<string, infer File> ? File : never;

interface Page {
  addEventListener: (
    type: "beforeunload" | "pagehide",
    listener: (event: Event) => void
  ) => void;
}

interface Options {
  /** The id of the account that is signed in, or null while the hub has not said, or says no more. */
  account: () => string | null;
  delayMs?: number;
  page?: () => Page;
  storage?: () => Pick<Storage, "getItem" | "removeItem" | "setItem">;
  /** What the version a draft started from says in a file, whose lines nobody is asked about again. */
  wasIn: (set: string, from: number, path: string) => string | undefined;
}

const KEEP_MS = 400;

/**
 * What a person changed of each set and did not save, where `change` starts from version `from` unless
 * there is a draft already. It outlives a save that failed, a reload and a
 * sign-in that ran out, in this tab alone. A file with a line that may be a secret is held in memory
 * and written nowhere, so the browser asks before it leaves a page with one.
 */
export const createDrafts = ({
  account,
  delayMs = KEEP_MS,
  page = () => window,
  storage = () => sessionStorage,
  wasIn,
}: Options) => {
  const listeners = new Set<() => void>();
  const drafts = new Map<string, Draft | null>();
  const waiting = new Set<string>();
  const unkept = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isWatching = false;
  let known: string | null = null;

  const writer = () => {
    known = account() ?? known;

    return known;
  };

  const mayWrite = (
    set: string,
    { edits, from }: Draft,
    path: string,
    file: FileEdit
  ) => {
    if (file === null) {
      return true;
    }

    const was = from === null ? undefined : wasIn(set, from, path);
    const fine = new Set(edits.fine.get(path));
    const lines = file.text.split("\n");

    return secretsIn(file.text, was).every(
      ({ line, sure }) => !sure && fine.has(lines[line - 1] ?? "")
    );
  };

  const write = (set: string, draft: Draft, place: string) => {
    const all = [...draft.edits.files];

    const files = all.filter(([path, file]) =>
      mayWrite(set, draft, path, file)
    );

    storage().setItem(
      place,
      JSON.stringify({
        ...draft.edits,
        files,
        fine: [...draft.edits.fine],
        from: draft.from,
      })
    );

    return files.length === all.length;
  };

  const keep = (set: string) => {
    const draft = drafts.get(set) ?? null;
    const by = writer();
    let isKept = draft === null;

    if (by !== null) {
      const place = draftPlace(by, set);

      try {
        if (draft === null) {
          storage().removeItem(place);
        } else {
          isKept = write(set, draft, place);
        }
      } catch {
        isKept = draft === null;
      }
    }

    if (isKept) {
      unkept.delete(set);
    } else {
      unkept.add(set);
    }
  };

  const flush = () => {
    clearTimeout(timer);

    for (const set of waiting) {
      keep(set);
    }

    waiting.clear();
  };

  const watch = () => {
    if (isWatching) {
      return;
    }

    isWatching = true;
    page().addEventListener("pagehide", flush);
    page().addEventListener("beforeunload", (event) => {
      flush();

      if (unkept.size > 0) {
        event.preventDefault();
      }
    });
  };

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const get = (set: string) => {
    const held = drafts.get(set);
    const by = writer();

    if (held !== undefined || by === null) {
      return held ?? null;
    }

    let draft: Draft | null = null;

    try {
      draft = draftIn(storage().getItem(draftPlace(by, set)));
    } catch {
      draft = null;
    }

    drafts.set(set, draft);

    return draft;
  };

  const set = (id: string, draft: Draft | null) => {
    const isWorth =
      draft !== null &&
      (isFirstVersion(draft.from) ||
        isEdited(draft.edits) ||
        draft.edits.what !== null);

    writer();
    drafts.set(id, isWorth ? draft : null);
    waiting.add(id);
    watch();
    clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
    emit();
  };

  onForget(() => {
    clearTimeout(timer);
    drafts.clear();
    waiting.clear();
    unkept.clear();
    known = null;
    emit();
  });

  return {
    flush,
    get,
    set,
    change: (id: string, from: number | null, how: (edits: Edits) => Edits) => {
      const { edits, from: started } = get(id) ?? { edits: NO_EDITS, from };
      set(id, { edits: how(edits), from: started });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export type Drafts = ReturnType<typeof createDrafts>;
