import { createPart } from "@/lib/part";

/** The code of the pages about setups, which comes after the rest of the hub. */
export const setupsPart = createPart(async () => {
  const { SetupsPage } = await import("@/components/setups-page");

  return SetupsPage;
});
