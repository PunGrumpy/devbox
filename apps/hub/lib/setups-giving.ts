import { copyingStore } from "@/lib/copying";
import type { Machine } from "@/lib/machines";
import type { OpOutcome } from "@/lib/ops";
import { machinesNow } from "@/lib/setups-lists-store";
import { setupsStore } from "@/lib/setups-store";
import { stillGoing } from "@/lib/setups-takers";
import type { Giving, Told } from "@/lib/setups-takers";
import { thingKey } from "@/lib/setups-view";

import type {
  GiveAnswer,
  GiveAsked,
  Setup,
} from "../../../packages/machine/src/setup";

interface Fleet {
  readonly copying: Pick<
    typeof copyingStore,
    "expect" | "forgetRefused" | "letGo" | "refuse" | "went"
  >;
  readonly give: typeof setupsStore.give;
  readonly machines: () => readonly Machine[];
}

const keysOf = ({ things }: Giving) => things.map(thingKey);

const alikeIn = (givings: readonly Giving[]) =>
  [
    ...Map.groupBy(givings, (giving) =>
      JSON.stringify([giving.restart, keysOf(giving).toSorted()])
    ).values(),
  ].flatMap((alike) => {
    const [first] = alike;

    return first === undefined
      ? []
      : [
          {
            alike,
            asked: {
              machines: alike.map(({ machine }) => machine),
              restart: first.restart,
              things: first.things.map(({ id, kind }) => ({ id, kind })),
            } satisfies GiveAsked,
          },
        ];
  });

const isMachine = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const saidOf = (outcome: OpOutcome<GiveAnswer>, to: string) => {
  if (!outcome.ok) {
    return { run: null, why: outcome.signedOut ? null : outcome.message };
  }

  const { refused, started } = outcome.value;

  return {
    run: started.find(({ machine }) => isMachine(machine, to))?.run ?? null,
    why: refused.find(({ machine }) => isMachine(machine, to))?.why ?? null,
  };
};

/**
 * Has the hub give machines what a person pressed for. The hub keeps it from then on, so the page can
 * close, and the page only follows what starts at once. A request names one list of things and says once
 * whether T3 Code may restart, so machines that get other things, or where the page said something else
 * of that, go in another one. `handOut` takes the setup as the hub answered it, or as the page has it
 * where the press asks the hub for no change, and that can only take away from what the page said.
 */
export const createGiving = ({ copying, give, machines }: Fleet) => {
  const send = async (
    id: string,
    asked: GiveAsked,
    alike: readonly Giving[],
    isNow: ReadonlySet<string>
  ) => {
    const brings = alike.map((giving) => ({
      keys: keysOf(giving),
      to: giving.machine,
    }));

    const followed = new Set(
      brings.flatMap((bring) =>
        isNow.has(bring.to) && copying.expect(bring) ? [bring.to] : []
      )
    );

    const outcome = await give(id, asked);

    for (const bring of brings) {
      const { to } = bring;
      const { run, why } = saidOf(outcome, to);

      if (why !== null) {
        copying.refuse(bring, why);
      } else if (!followed.has(to)) {
        copying.forgetRefused(to);
      } else if (run === null) {
        copying.letGo(to);
      } else {
        copying.went(bring, run);
      }
    }
  };

  return {
    handOut: async (
      { now, waits }: Pick<Told, "now" | "waits">,
      setup: Setup
    ) => {
      const isNow = new Set(now.map(({ machine }) => machine));

      const givings = stillGoing(
        [...now, ...waits.map((each) => ({ ...each, restart: false }))],
        setup,
        machines()
      );

      await Promise.all(
        alikeIn(givings).map(async ({ alike, asked }) => {
          await send(setup.id, asked, alike, isNow);
        })
      );
    },
  };
};

export const { handOut } = createGiving({
  copying: copyingStore,
  give: setupsStore.give,
  machines: machinesNow,
});
