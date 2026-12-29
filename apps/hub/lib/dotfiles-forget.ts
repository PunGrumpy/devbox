const PREFIX = "devbox-dotfiles:";

type Held = Pick<Storage, "key" | "length" | "removeItem">;

const listeners = new Set<() => void>();

/** Where a browser keeps what `account` changed of the set `set` and did not save. */
export const draftPlace = (account: string, set: string) =>
  `${PREFIX}${account}:${set}`;

/** Calls `forget` once a person signs out, so nothing of theirs stays in this page's memory. */
export const onForget = (forget: () => void) => {
  listeners.add(forget);

  return () => {
    listeners.delete(forget);
  };
};

const opened = (storage: () => Held) => {
  try {
    return storage();
  } catch {
    return null;
  }
};

const removeFrom = (storage: Held, account: string | null) => {
  const kept = account === null ? null : draftPlace(account, "");

  const places = Array.from({ length: storage.length }, (_, index) =>
    storage.key(index)
  );

  for (const place of places) {
    if (
      place?.startsWith(PREFIX) === true &&
      (kept === null || !place.startsWith(kept))
    ) {
      storage.removeItem(place);
    }
  }
};

/**
 * Forgets the dotfiles that anybody but `account` changed in this tab and did not save, or
 * everybody's where nobody is signed in any more. A session that ended by itself is not that: its
 * drafts are there again after the same person signs in.
 */
export const forgetDrafts = (
  account: string | null,
  storage: () => Held = () => sessionStorage
) => {
  const open = opened(storage);

  if (open !== null) {
    removeFrom(open, account);
  }

  if (account === null) {
    for (const forget of listeners) {
      forget();
    }
  }
};
