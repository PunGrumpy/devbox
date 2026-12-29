/** A part of the page that comes in a file of its own: on its way, there, or not fetched. */
export type PartState<Part> =
  | { readonly kind: "coming" }
  | { readonly kind: "failed" }
  | { readonly kind: "there"; readonly part: Part };

/**
 * A part of the page that only some visitors need, as a store React can follow. It is fetched once
 * somebody subscribes or asks for it, so a page without it pays nothing for it. One that did not
 * arrive can be asked for again, which a component of React's own `lazy` cannot. `follow` hears of
 * it and does not ask.
 */
export const createPart = <Part>(load: () => Promise<Part>) => {
  const listeners = new Set<() => void>();
  const first: PartState<Part> = { kind: "coming" };
  let state: PartState<Part> = first;
  let isAsked = false;

  const set = (next: PartState<Part>) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const fetchIt = async () => {
    isAsked = true;

    try {
      set({ kind: "there", part: await load() });
    } catch {
      set({ kind: "failed" });
    }
  };

  const ask = async () => {
    if (!isAsked) {
      await fetchIt();
    }
  };

  const follow = (listener: () => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

  return {
    ask,
    follow,
    again: async () => {
      if (state.kind === "failed") {
        set(first);
        await fetchIt();
      }
    },
    getServerState: () => first,
    getState: () => state,
    subscribe: (listener: () => void) => {
      const leave = follow(listener);

      void ask();

      return leave;
    },
  };
};
