import { useState } from "react";

import { requestVersion } from "@/lib/dotfiles";
import type { SetRow, VersionRow } from "@/lib/dotfiles";
import { contentOf, rebased, withFile } from "@/lib/dotfiles-draft";
import type { Content } from "@/lib/dotfiles-draft";
import type { Draft } from "@/lib/dotfiles-kept";
import { drafts, versions } from "@/lib/dotfiles-store";
import { markSignedOut } from "@/lib/store";

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "asking" }
  | { readonly kind: "refused"; readonly why: string };

interface NewerProps {
  /** What the version the person started from holds, or null where the hub no longer says. */
  base: Content | null;
  draft: Draft | null;
  id: string;
  row: SetRow;
}

const NONE: readonly string[] = [];

/**
 * What to do where somebody saved a set while a person was changing it. `put` moves what the person
 * changed onto the newest version. A file both changed stays as this person has it, until they take
 * the other.
 */
export const useNewer = ({ base, draft, id, row }: NewerProps) => {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [both, setBoth] = useState(NONE);
  const [newest] = row.versions;
  const isBehind = draft !== null && draft.from !== newest.n;

  const wholeOf = async ({ n }: VersionRow) => {
    const known = versions.read(id, n);

    if (known?.kind === "there") {
      return known.whole;
    }

    const answer = await requestVersion(id, n);

    if (answer.ok) {
      versions.put(answer.value);

      return answer.value;
    }

    if (answer.signedOut) {
      markSignedOut();
    }

    setPhase({ kind: "refused", why: answer.message });

    return null;
  };

  return {
    isBehind,
    phase,
    both:
      draft === null
        ? NONE
        : both.filter((path) => draft.edits.files.has(path)),
    keepMine: (path: string) => {
      setBoth(both.filter((each) => each !== path));
    },
    put: async (onto: VersionRow = newest) => {
      setPhase({ kind: "asking" });
      const whole = await wholeOf(onto);
      const mine = drafts.get(id);

      if (whole === null || mine === null) {
        return;
      }

      const now = contentOf(whole);
      const merged = rebased(base ?? now, now, mine.edits);
      drafts.set(id, { edits: merged.edits, from: onto.n });
      setBoth(merged.both);
      setPhase({ kind: "idle" });
    },
    takeTheirs: (path: string) => {
      const mine = drafts.get(id);

      const read =
        mine === null || mine.from === null
          ? undefined
          : versions.read(id, mine.from);

      if (mine === null || read?.kind !== "there") {
        return;
      }

      const now = contentOf(read.whole);
      const theirs = now.files.find((file) => file.path === path) ?? null;

      drafts.set(id, {
        ...mine,
        edits: withFile(
          now,
          mine.edits,
          path,
          theirs === null ? null : { runs: theirs.runs, text: theirs.text }
        ),
      });
    },
  };
};

export type Newer = ReturnType<typeof useNewer>;
