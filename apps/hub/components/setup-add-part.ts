import { lend } from "@/components/has-hub";
import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";

/** What adds things to a setup, which a person who only looks at one does not wait for. */
export const setupAddPart = createPart(async () => {
  const { SetupAdd } = await import("@/components/setup-add");

  lend(HUB_PARTS);

  return SetupAdd;
});
