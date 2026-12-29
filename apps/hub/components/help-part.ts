import { createPart } from "@/lib/part";

/**
 * How to set a hub up, which only a hub that lacks something says. It comes in a file of its own, so
 * no other page pays for it.
 */
export const helpPart = createPart(async () => {
  const { HelpText } = await import("@/components/help-code");

  return HelpText;
});
