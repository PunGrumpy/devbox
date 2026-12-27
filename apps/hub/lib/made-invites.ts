import type { Invite, MadeInvite } from "@/lib/invites";

/** A new invite with its link, and whether the browser took the copy. */
export interface MadeLink extends MadeInvite {
  readonly copied: boolean;
}

const NONE: readonly MadeLink[] = [];

// WARNING: a link lets its holder in. It is in this memory alone, and must reach no storage or log.
/**
 * The links made in this tab, kept until the owner is done with each: the hub gives a link once, and
 * another page or a second invite must not lose it.
 */
export const createMadeInvitesStore = () => {
  const listeners = new Set<() => void>();
  let state = NONE;

  const set = (next: readonly MadeLink[]) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  return {
    add: (made: MadeLink) => {
      set([...state.filter((each) => each.id !== made.id), made]);
    },
    drop: (id: string) => {
      set(state.filter((each) => each.id !== id));
    },
    getServerState: () => NONE,
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** The link of `invite`, unless somebody made another in its place since. */
export const linkOf = (
  { expiresAt, id }: Pick<Invite, "expiresAt" | "id">,
  links: readonly MadeLink[]
) =>
  links.find((each) => each.id === id && each.expiresAt === expiresAt) ?? null;

export const madeInvitesStore = createMadeInvitesStore();
