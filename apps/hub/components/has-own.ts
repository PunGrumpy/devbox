import { hub } from "@/components/has-hub";
import type { OneSkill } from "@/components/has-skill";
import type { createPart } from "@/lib/part";

let one: ReturnType<typeof createPart<typeof OneSkill>> | null = null;

/** What a skill opens to, which comes once a person looks through the list. */
export const skillPart = () => {
  one ??= hub().createPart(async () => {
    const { OneSkill: Panel } = await import("@/components/has-skill");

    return Panel;
  });

  return one;
};
