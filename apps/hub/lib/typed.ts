import { z } from "zod";

import { carried } from "@/lib/kept";
import { onSessionEnd } from "@/lib/store";

const KEY = "devbox-typed";

const heldSchema = z.object({
  account: z.string(),
  address: z.string().startsWith("#"),
  parts: z.array(
    z.object({ id: z.string(), json: z.string(), name: z.string() })
  ),
});

type Held = z.infer<typeof heldSchema>;

type Place = Pick<Window, "location" | "sessionStorage">;

const HOME: ReadonlySet<string> = new Set(["", "#", "#/"]);

/**
 * What a person had typed when the hub ended their session. GitHub's sign-in leaves the page and
 * comes back to Home, so the tab holds it, with the address it was typed at, until the same account
 * is back. Another account, or one that opened another page first, never sees it. What a form keeps
 * holds no secret, and neither does this. A browser that keeps nothing for a tab loses it.
 */
export const createTyped = (place: () => Place, memories = carried) => {
  let account: string | null = null;

  const write = (held: Held) => {
    try {
      place().sessionStorage.setItem(KEY, JSON.stringify(held));

      return true;
    } catch {
      return false;
    }
  };

  const takeHeld = () => {
    try {
      const { sessionStorage } = place();
      const held = sessionStorage.getItem(KEY);
      sessionStorage.removeItem(KEY);

      return held === null
        ? null
        : (heldSchema.safeParse(JSON.parse(held)).data ?? null);
    } catch {
      return null;
    }
  };

  return {
    ended: () => {
      const parts = [...memories].flatMap(([id, memory]) =>
        memory.take().map((each) => ({ id, ...each }))
      );

      if (account !== null && parts.length > 0) {
        write({ address: place().location.hash, account, parts });
      }

      account = null;
    },
    isOf: (id: string, isOpening: boolean) => {
      if (id === account) {
        return;
      }

      account = id;
      const held = takeHeld();
      const { location } = place();

      if (held?.account !== id || !isOpening) {
        return;
      }

      if (HOME.has(location.hash)) {
        location.replace(held.address);
      }

      if (location.hash === held.address) {
        for (const { id: memory, json, name } of held.parts) {
          memories.get(memory)?.put(name, json);
        }
      }
    },
  };
};

export const typed = createTyped(() => window);

onSessionEnd(typed.ended);
