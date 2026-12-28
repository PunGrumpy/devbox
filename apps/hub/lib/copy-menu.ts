import { cannotTake } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { router } from "@/lib/route";

/** The way to give a machine what another one has, for a menu of what can be done to it now. */
export const copyChoices = (machine: Machine) => {
  const why = cannotTake(machine);

  return why === null || why === "busy"
    ? [
        {
          key: "copy-setup",
          label: "Copy a setup to it",
          onSelect: () => {
            router.navigate({ kind: "copy-setup", to: machine.name });
          },
        },
      ]
    : [];
};
