import { isCopying, copyingStore } from "@/lib/copying";
import { asksFor } from "@/lib/setups-give";
import { thingKey } from "@/lib/setups-view";

import type { Thing } from "../../../packages/machine/src/setup";

/** Things for one machine that a person pressed for. */
export interface Giving {
  readonly machine: string;
  /** Whether the person agreed that T3 Code restarts there, which ends the agent sessions open in it. */
  readonly restart: boolean;
  readonly things: readonly Thing[];
}

type Copying = Pick<typeof copyingStore, "getCopyings" | "start" | "subscribe">;

/**
 * Gives machines what a person pressed for, as copies. A machine takes one at a time, so what is
 * pressed for while it is at one waits, and goes in one copy once that ended well. Nothing goes after
 * one that did not: the machine's line says so, and lacks the rest for the next press.
 */
export const createGiving = (copying: Copying) => {
  const waiting = new Map<string, Giving>();
  let leave: (() => void) | null = null;

  const start = ({ machine, restart, things }: Giving) => {
    copying.start({
      asks: asksFor(things, restart),
      keys: things.map(thingKey),
      to: machine,
    });
  };

  const goOn = () => {
    for (const [machine, giving] of waiting) {
      const now = copying.getCopyings().get(machine);

      if (!isCopying(now)) {
        waiting.delete(machine);

        if (now?.phase === "done") {
          start(giving);
        }
      }
    }

    if (waiting.size === 0) {
      leave?.();
      leave = null;
    }
  };

  const put = (giving: Giving) => {
    const { machine, restart, things } = giving;
    const before = waiting.get(machine);
    const had = new Set(before?.things.map(thingKey));

    waiting.set(machine, {
      machine,
      restart: restart || before?.restart === true,
      things: [
        ...(before?.things ?? []),
        ...things.filter((thing) => !had.has(thingKey(thing))),
      ],
    });
    leave ??= copying.subscribe(goOn);
  };

  return {
    give: (giving: Giving) => {
      if (isCopying(copying.getCopyings().get(giving.machine))) {
        put(giving);
      } else {
        start(giving);
      }
    },
  };
};

export const { give } = createGiving(copyingStore);
