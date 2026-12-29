import { useSyncExternalStore } from "react";

export interface Chosen {
  readonly key: string;
  readonly kind: "agent" | "app" | "skill" | "tool";
  readonly id: string;
  readonly name: string;
  readonly about: string;
  readonly source: string | null;
}

let chosen: readonly Chosen[] = [];
const hears = new Set<() => void>();
const tell = (next: readonly Chosen[]) => {
  chosen = next;
  for (const hear of hears) {
    hear();
  }
};

/** What a person chose for a machine that is not there yet. It starts with nothing. */
export const newMachine = {
  add: (more: readonly Chosen[]) => tell([...chosen, ...more.filter(({ key }) => !chosen.some((each) => each.key === key))]),
  drop: (key: string) => tell(chosen.filter((each) => each.key !== key)),
  set: tell,
  use: () =>
    useSyncExternalStore(
      (hear) => {
        hears.add(hear);
        return () => hears.delete(hear);
      },
      () => chosen
    ),
};
