import { cannotTake } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { router } from "@/lib/route";

/** The way to share a setup with a machine, for a menu of what can be done to it now. */
export const shareChoices = (machine: Machine) => {
  const why = cannotTake(machine);

  return why === null || why === "busy"
    ? [
        {
          key: "share-setup",
          label: "Share a setup with it",
          onSelect: () => {
            router.navigate({ kind: "setup-form", machines: [machine.name] });
          },
        },
      ]
    : [];
};
