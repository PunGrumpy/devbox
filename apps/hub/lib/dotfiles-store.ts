import { askOnce } from "@/lib/ask-once";
import { requestShelf, requestVersion } from "@/lib/dotfiles";
import type { Whole } from "@/lib/dotfiles";
import { onForget } from "@/lib/dotfiles-forget";
import { createDrafts } from "@/lib/dotfiles-kept";
import { createSaves } from "@/lib/dotfiles-saved";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { meStore } from "@/lib/me-store";
import { refreshWithPage } from "@/lib/part-refresh";
import { markSignedOut } from "@/lib/store";

/** What the page knows of what a version holds. */
export type Read =
  | { readonly kind: "coming" }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "there"; readonly whole: Whole };

const MOST = 40;
const AT_ONCE = 4;

const placeOf = (id: string, n: number) => `${id}/${n}`;

/**
 * What versions hold, which never changes once one is saved, so each is asked for once. A page of
 * many sets asks for a few at a time, and the ones shown longest ago are let go.
 */
export const createVersions = (
  request: (id: string, n: number) => ReturnType<typeof requestVersion>,
  onSignedOut: () => void
) => {
  const listeners = new Set<() => void>();
  const line: (readonly [id: string, n: number])[] = [];
  let reads: ReadonlyMap<string, Read> = new Map();
  let asking = 0;
  let round = 0;

  const set = (id: string, n: number, read: Read) => {
    const place = placeOf(id, n);
    const others = [...reads].filter(([each]) => each !== place);
    reads = new Map([...others.slice(1 - MOST), [place, read]]);

    for (const listener of listeners) {
      listener();
    }
  };

  const askNext: () => Promise<void> = async () => {
    const [first] = line.splice(0, 1);

    if (first === undefined) {
      return;
    }

    const [id, n] = first;
    const asked = round;
    asking += 1;
    const answer = await request(id, n);
    asking -= 1;

    if (!answer.ok && answer.signedOut) {
      onSignedOut();
    }

    if (asked === round) {
      set(
        id,
        n,
        answer.ok
          ? { kind: "there", whole: answer.value }
          : { kind: "failed", why: answer.message }
      );
    }

    await askNext();
  };

  const ask = (id: string, n: number) => {
    set(id, n, { kind: "coming" });
    line.push([id, n]);

    if (asking < AT_ONCE) {
      void askNext();
    }
  };

  const read = (id: string, n: number) => reads.get(placeOf(id, n));

  onForget(() => {
    line.length = 0;
    round += 1;
    reads = new Map();
  });

  return {
    read,
    again: ask,
    getState: () => reads,
    put: (whole: Whole) => {
      set(whole.id, whole.n, { whole, kind: "there" });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    want: (id: string, n: number) => {
      if (read(id, n) === undefined) {
        ask(id, n);
      }
    },
  };
};

export const shelfStore = createListStore(
  async () => await requestShelf(askOnce),
  markSignedOut,
  { pollMs: LIST_POLL_MS }
);

refreshWithPage(shelfStore.refresh);

export const saves = createSaves();

export const versions = createVersions(requestVersion, markSignedOut);

export const drafts = createDrafts({
  account: () => meStore.getState().user?.id ?? null,
  wasIn: (set, from, path) => {
    const read = versions.read(set, from);

    return read?.kind === "there"
      ? read.whole.files.find((file) => file.path === path)?.text
      : undefined;
  },
});
