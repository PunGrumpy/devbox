import { copyingStore, isCopying } from "@/lib/copying";
import type { Machine } from "@/lib/machines";
import { requestSetups } from "@/lib/setups";
import { asksFor } from "@/lib/setups-give";
import { stillGoing } from "@/lib/setups-takers";
import type { Giving, Told } from "@/lib/setups-takers";
import { namesIt, thingKey } from "@/lib/setups-view";
import { getHubState } from "@/lib/store";

import type { Setup } from "../../../packages/machine/src/setup";

interface Waiting extends Giving {
  readonly setupId: string;
}

interface Fleet {
  readonly copying: Pick<
    typeof copyingStore,
    "getCopyings" | "start" | "subscribe"
  >;
  readonly machines: () => readonly Machine[];
  readonly setups: () => Promise<readonly Setup[] | null>;
}

const inOne = (machine: string, givings: readonly Giving[]) =>
  ({
    machine,
    restart: givings.some(({ restart }) => restart),
    things: givings.flatMap(({ things }, nth) =>
      things.filter(
        (thing) =>
          !givings.slice(0, nth).some((before) => namesIt(before.things, thing))
      )
    ),
  }) satisfies Giving;

/**
 * Gives machines what a person pressed for, as copies. A machine takes one at a time, so what is
 * pressed for while it is at one waits, and goes in one copy once that ended well, as far as the hub
 * still has it so by then. Nothing goes after one that did not: the machine's line says so, and lacks
 * the rest for the next press. `handOut` takes the setup as the hub answered it, or as the page has it
 * where the press asks the hub for no change, and that can only take away from what the page said.
 */
export const createGiving = ({ copying, machines, setups }: Fleet) => {
  const waiting = new Map<string, readonly Waiting[]>();
  const turning = new Set<string>();
  let leave: (() => void) | null = null;

  const start = ({ machine, restart, things }: Giving) => {
    copying.start({
      asks: asksFor(things, restart),
      keys: things.map(thingKey),
      to: machine,
    });
  };

  const stopHere = () => {
    if (waiting.size === 0) {
      leave?.();
      leave = null;
    }
  };

  const takeTurn = async (machine: string, brought: ReadonlySet<string>) => {
    const kept = await setups();
    const givings = waiting.get(machine) ?? [];
    const copyings = copying.getCopyings();

    turning.delete(machine);

    if (isCopying(copyings.get(machine))) {
      return;
    }

    waiting.delete(machine);

    const giving = inOne(
      machine,
      givings.flatMap(({ setupId, ...each }) => {
        const setup = kept?.find(({ id }) => id === setupId);

        return setup === undefined
          ? []
          : stillGoing([each], setup, machines(), copyings, brought);
      })
    );

    if (giving.things.length > 0) {
      start(giving);
    }

    stopHere();
  };

  const goOn = () => {
    for (const machine of waiting.keys()) {
      const now = copying.getCopyings().get(machine);

      if (now?.phase === "done") {
        if (!turning.has(machine)) {
          turning.add(machine);
          void takeTurn(machine, now.keys);
        }
      } else if (!isCopying(now)) {
        waiting.delete(machine);
      }
    }

    stopHere();
  };

  return {
    handOut: ({ now }: Pick<Told, "now">, setup: Setup) => {
      const copyings = copying.getCopyings();

      for (const giving of stillGoing(now, setup, machines(), copyings)) {
        const { machine } = giving;
        const before = waiting.get(machine);

        if (before === undefined && !isCopying(copyings.get(machine))) {
          start(giving);
        } else {
          waiting.set(machine, [
            ...(before ?? []),
            { ...giving, setupId: setup.id },
          ]);
          leave ??= copying.subscribe(goOn);
        }
      }
    },
  };
};

export const { handOut } = createGiving({
  copying: copyingStore,
  machines: () => getHubState().snapshot?.machines ?? [],
  setups: async () => {
    const answer = await requestSetups();

    return answer.ok ? answer.value.setups : null;
  },
});
