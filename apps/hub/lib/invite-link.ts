import { z } from "zod";

const LINK = /^#\/?invite\/(?<token>[^/?]*)/u;
const KEY = "devbox-invite";

const heldSchema = z.object({
  isWanted: z.boolean(),
  token: z.string(),
});

/**
 * The invite this tab was opened with. `isWanted` once the person pressed the button that leads to
 * GitHub, so that it is taken when they are back.
 */
export type HeldInvite = z.infer<typeof heldSchema>;

type Place = Pick<
  Window,
  | "addEventListener"
  | "history"
  | "location"
  | "removeEventListener"
  | "sessionStorage"
>;

// WARNING: whoever has the token may use the hub. It goes in the body of a request and nowhere else.
/**
 * The invite whose link this tab opened. GitHub's sign-in leaves the page and comes back without
 * the link, so the tab keeps the token until it is used or found dead. The address loses it at once,
 * so that nobody reads it there or shares it by accident. A browser that keeps nothing for a tab
 * needs the link opened again after GitHub. `want` has the invite taken once the person is back, and
 * `drop` forgets it. Both leave alone an invite opened since the one of `token`.
 */
export const createInviteLink = (place: () => Place) => {
  const listeners = new Set<() => void>();
  let state: HeldInvite | null = null;

  const read = () => {
    try {
      const held = place().sessionStorage.getItem(KEY);

      return held === null
        ? null
        : (heldSchema.safeParse(JSON.parse(held)).data ?? null);
    } catch {
      return null;
    }
  };

  const write = (held: HeldInvite | null) => {
    try {
      if (held === null) {
        place().sessionStorage.removeItem(KEY);
      } else {
        place().sessionStorage.setItem(KEY, JSON.stringify(held));
      }

      return true;
    } catch {
      return false;
    }
  };

  const set = (held: HeldInvite | null) => {
    state = held;
    write(held);

    for (const listener of listeners) {
      listener();
    }
  };

  const open = () => {
    const { history, location } = place();
    const token = LINK.exec(location.hash)?.groups?.token;

    if (token === undefined) {
      return;
    }

    history.replaceState(history.state, "", "#/");
    set({ token, isWanted: false });
  };

  return {
    drop: (token: string) => {
      if (state?.token === token) {
        set(null);
      }
    },
    getServerState: () => null,
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      if (listeners.size === 1) {
        state = read();
        open();
        place().addEventListener("hashchange", open);
      }

      return () => {
        listeners.delete(listener);

        if (listeners.size === 0) {
          place().removeEventListener("hashchange", open);
        }
      };
    },
    want: (token: string) => {
      if (state?.token === token) {
        set({ ...state, isWanted: true });
      }
    },
  };
};

export const inviteLink = createInviteLink(() => window);
