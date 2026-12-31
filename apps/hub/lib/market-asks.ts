import { keyOfTick, oneCopy } from "@/lib/copy-one";
import type { OneTick } from "@/lib/copy-one";
import { asksOf } from "@/lib/copy-setup";
import { applyingStore, copyingStore } from "@/lib/copying";
import type { Machine } from "@/lib/machines";
import { againKeys } from "@/lib/market-standing";
import { toggled } from "@/lib/recipe";
import type { Spec } from "@/lib/recipe";
import { applyRequestOf, chosenSpec } from "@/lib/setup";

/**
 * Has `machine` add `tick` to what it has, and take nothing off. `mayRestart` says that the person
 * knows that T3 Code there restarts for it.
 */
export const install = (
  tick: OneTick,
  machine: Machine,
  mayRestart: boolean
) => {
  copyingStore.start({
    asks: asksOf(oneCopy(tick, machine), mayRestart),
    keys: [keyOfTick(tick)],
    to: machine.name,
  });
};

const setUp = (
  machine: Machine,
  keys: readonly string[],
  change: (chosen: Spec) => Spec
) => {
  const chosen = chosenSpec(machine);

  if (chosen !== null) {
    applyingStore.start({
      keys,
      asks: [applyRequestOf(machine, change(chosen))],
      to: machine.name,
    });
  }
};

/** Has `machine` set itself up with the list it has, which starts what stopped. */
export const startAgain = (tick: OneTick, machine: Machine) => {
  setUp(machine, againKeys(tick), (chosen) => chosen);
};

/** Has `machine` set itself up with its list without `tick`. */
export const takeOff = (tick: OneTick, machine: Machine) => {
  setUp(machine, [keyOfTick(tick)], (chosen) => toggled(chosen, tick));
};
