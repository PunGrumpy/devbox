import type { Invite, MadeInvite } from "@/lib/invites";

/**
 * A new invite with its link. `copy` is `held` for the one link this page copied last, `refused` when
 * the browser would not copy it, and null once another took its place.
 */
export interface MadeLink extends MadeInvite {
  readonly copy: "held" | "refused" | null;
}

const NONE: readonly MadeLink[] = [];

// WARNING: a link lets its holder in. It is in this memory alone, and must reach no storage or log.
/**
 * The links made in this tab, kept until the owner is done with each: the hub gives a link once, and
 * another page or a second invite must not lose it. They go when another account signs in here, and
 * one still on its way then never comes: `begin` runs before a link is asked for and gives what
 * keeps it. `tellCopy` says whether the browser copied the link of an invite.
 */
export const createMadeInvitesStore = () => {
  const listeners = new Set<() => void>();
  let state = NONE;
  let account: string | null = null;
  let turn = 0;

  const set = (next: readonly MadeLink[]) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const tellCopy = (id: string, copied: boolean) => {
    set(
      state.map((each) => {
        if (each.id === id) {
          return { ...each, copy: copied ? "held" : "refused" };
        }

        return copied && each.copy === "held" ? { ...each, copy: null } : each;
      })
    );
  };

  return {
    tellCopy,
    begin: () => {
      const mine = turn;

      return (made: MadeInvite, copied: boolean) => {
        if (mine === turn) {
          set([
            ...state.filter((each) => each.id !== made.id),
            { ...made, copy: null },
          ]);
          tellCopy(made.id, copied);
        }
      };
    },
    drop: (id: string) => {
      set(state.filter((each) => each.id !== id));
    },
    keepFor: (id: string | null) => {
      if (id !== account) {
        account = id;
        turn += 1;
        set(NONE);
      }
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
