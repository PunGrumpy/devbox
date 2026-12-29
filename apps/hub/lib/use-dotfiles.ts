import { useEffect, useSyncExternalStore } from "react";

import { DEVBOX_ID } from "@/lib/dotfiles";
import type { SetRow, Shelf } from "@/lib/dotfiles";
import { drafts, saves, shelfStore, versions } from "@/lib/dotfiles-store";
import type { Read } from "@/lib/dotfiles-store";
import type { Machine } from "@/lib/machines";

const COMING: Read = { kind: "coming" };

const noDraft = () => null;

/** What the hub keeps, with what this page saved since the hub last said so. */
export const useShelf = () => {
  const { rows, why } = useSyncExternalStore(
    shelfStore.subscribe,
    shelfStore.getState,
    shelfStore.getServerState
  );

  const saved = useSyncExternalStore(
    saves.subscribe,
    saves.getState,
    saves.getState
  );

  return { why, shelf: saved?.over === rows ? saved.shelf : rows };
};

/** What version `n` of a set holds, asked for once something shows it, or null where there is none to ask for. */
export const useVersion = (id: string, n: number | null) => {
  const read = () => (n === null ? null : (versions.read(id, n) ?? null));

  const known = useSyncExternalStore(versions.subscribe, read, read);
  const isUnasked = n !== null && known === null;

  useEffect(() => {
    if (isUnasked) {
      versions.want(id, n);
    }
  }, [id, isUnasked, n]);

  return isUnasked ? COMING : known;
};

/** What the person changed of a set and did not save, or null where that is nothing. */
export const useDraft = (id: string) =>
  useSyncExternalStore(drafts.subscribe, () => drafts.get(id), noDraft);

/** The set that comes with devbox. */
export const devboxOf = ({ sets }: Shelf) =>
  sets.find(({ id }) => id === DEVBOX_ID) ?? null;

/** What devbox's own set holds, or null while the page does not know, or may not. */
export const useDevbox = (shelf: Shelf | null, isOwner: boolean) =>
  useVersion(
    DEVBOX_ID,
    isOwner && shelf !== null ? (devboxOf(shelf)?.versions[0].n ?? null) : null
  );

/** The name in the picture of a set: a machine that has it, or else any. */
export const hostOf = (
  { id }: Pick<SetRow, "id">,
  shelf: Shelf,
  machines: readonly Machine[]
) =>
  shelf.machines.find(({ set }) => set === id)?.name ??
  machines[0]?.name ??
  "box-1";
