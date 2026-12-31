import { useSyncExternalStore } from "react";

import { ago } from "@/lib/machines";

const SECOND_MS = 1000;

const subscribe = (listener: () => void) => {
  const timer = setInterval(listener, SECOND_MS);

  return () => {
    clearInterval(timer);
  };
};

/** When the hub last answered, and whether it answers now. */
export interface Checked {
  readonly checkedAt: string;
  readonly failing: boolean;
}

const textOf = ({ checkedAt, failing }: Checked, now: number) => {
  const checked = ago(checkedAt, now);

  return failing ? `Not answering, checked ${checked}` : `Checked ${checked}`;
};

/**
 * When the hub last answered, in words that count on by the second. Only what shows them renders
 * again for it: the rest of the page counts from `getNow`, which moves with each answer.
 */
export const useChecked = (checked: Checked) =>
  useSyncExternalStore(
    subscribe,
    () => textOf(checked, Date.now()),
    () => textOf(checked, 0)
  );
