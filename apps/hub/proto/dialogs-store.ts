import { useSyncExternalStore } from "react";

import type { MachineId } from "./data";

export type Target = MachineId | "new" | "setup" | null;

export type Open =
  | { readonly kind: "find"; readonly to: Target }
  | { readonly kind: "name"; readonly names: readonly string[] }
  | { readonly kind: "repo"; readonly names: readonly string[] }
  | { readonly kind: "skill"; readonly name: string };

let stack: readonly Open[] = [];
const hears = new Set<() => void>();
const tell = (next: readonly Open[]) => {
  stack = next;
  for (const hear of hears) {
    hear();
  }
};

export const dialogs = {
  close: () => tell(stack.slice(0, -1)),
  open: (next: Open) => tell([...stack, next]),
  use: () =>
    useSyncExternalStore(
      (hear) => {
        hears.add(hear);
        return () => hears.delete(hear);
      },
      () => stack
    ),
};
